"""FastAPI 主应用入口。

设计要点：
- 前端手动触发入口（POST /publish, POST /crawl, POST /calibrate）
- Webhook 接收主项目事件
- 健康检查端点
- mTLS 双向证书认证
- 启动时初始化 DB/Redis/Chromium/Scheduler
- A1：内部令牌鉴权 fail-closed（不分环境），OPTIONS 豁免收紧为健康探测路径
- B1：发布类请求转入后台执行并立即返回 accepted（重试等待移出请求协程）
- C1~C4：健康端点脱敏 / 异常回包脱敏 / 请求体限流 / 契约兼容别名路由
"""

from __future__ import annotations

import asyncio
import importlib
import os
import sys
import types
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# ---------------------------------------------------------------------------
# 导入自举：cookie-auto 根目录名含连字符，不能作为常规包名导入。
# 注册等价命名空间包 cookie_auto（与 tests/conftest、tests/test_workers_contract
# 的既有模式一致），使本模块同时支持两种加载方式：
#   1) uvicorn api.main:app / python -m api.main （api 为顶层包）
#   2) pytest 中以 cookie_auto.api.main 形式导入
# ---------------------------------------------------------------------------
_ROOT_DIR = str(Path(__file__).resolve().parent.parent)
if "cookie_auto" not in sys.modules:
    _ns_pkg = types.ModuleType("cookie_auto")
    _ns_pkg.__path__ = [_ROOT_DIR]  # type: ignore[attr-defined]
    sys.modules["cookie_auto"] = _ns_pkg

for _sub in (
    "core",
    "workers",
    "uploaders",
    "crawlers",
    "cache",
    "config",
    "store",
    "tools",
    "model",
    "proxy",
    "libs",
    "internal_auth",
):
    if f"cookie_auto.{_sub}" not in sys.modules:
        try:
            importlib.import_module(f"cookie_auto.{_sub}")
        except Exception:  # noqa: BLE001 —— 子模块缺失不阻断主应用加载
            pass

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator

from cookie_auto.core import STATIC_CONFIG, close_db, close_redis, init_db, logger
from cookie_auto.core.chromium import close_chromium_manager, get_chromium_manager
from cookie_auto.core.mtls import verify_webhook_signature
from cookie_auto.internal_auth import is_internal_request_authorized
from cookie_auto.tools.utils import validate_safe_name
from cookie_auto.workers.scheduler import get_scheduler


# ============================================================================
# 启动安全校验（A1：fail-closed）
# ============================================================================

# C3：请求体大小上限（2MB）
MAX_REQUEST_BODY_BYTES = 2 * 1024 * 1024


def require_internal_token() -> None:
    """校验内部令牌已配置且足够强（A1：不分环境，缺失即拒绝启动）。

    Raises:
        RuntimeError: COOKIE_AUTO_INTERNAL_TOKEN（回退 MAIN_PROJECT_INTERNAL_TOKEN）
            未配置或长度不足 32 字节
    """
    token = STATIC_CONFIG.main_project_internal_token
    if len(token) < 32:
        raise RuntimeError(
            "启动被拒绝：COOKIE_AUTO_INTERNAL_TOKEN（回退 MAIN_PROJECT_INTERNAL_TOKEN）"
            "未配置或长度不足 32 字节。"
            '生成方法：python -c "import secrets; print(secrets.token_urlsafe(48))"'
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    """应用生命周期管理。"""
    logger.info("Cookie 自动化子系统启动中...")

    # A1：内部令牌校验必须最先执行 —— 无令牌一律拒绝启动
    require_internal_token()

    if STATIC_CONFIG.environment == "production":
        missing = []
        if not STATIC_CONFIG.database_url or "user:pass@localhost" in STATIC_CONFIG.database_url:
            missing.append("DATABASE_URL")
        if not STATIC_CONFIG.redis_url or "localhost" in STATIC_CONFIG.redis_url:
            missing.append("REDIS_URL")
        if len(STATIC_CONFIG.webhook_hmac_secret) < 32:
            missing.append("COOKIE_AUTO_WEBHOOK_SECRET (>=32 bytes)")
        # A3：Cookie 凭据静态加密密钥（production 缺失 → fail-closed 拒绝启动）
        if not os.getenv("COOKIE_ENCRYPTION_KEY", "").strip():
            missing.append(
                "COOKIE_ENCRYPTION_KEY (base64 编码 >=32 字节，"
                '生成方法: python -c "import os,base64; '
                'print(base64.b64encode(os.urandom(32)).decode())")'
            )
        if missing:
            raise RuntimeError(
                "Production configuration is incomplete: " + ", ".join(missing)
            )

    # A3：初始化加密主密钥（production 已由上方校验兜底；
    # 开发环境缺失时生成临时密钥并 WARN，跨重启不可读属预期）
    from cookie_auto.core.crypto import load_master_key
    load_master_key()

    # A4：mTLS 诚实化 —— production 三证任一缺失直接拒绝启动（uvicorn 层面拦截见 __main__）
    from cookie_auto.core.mtls import build_uvicorn_ssl_args
    build_uvicorn_ssl_args()

    # 启动审计日志 Worker
    from cookie_auto.core.logger import start_audit_worker
    start_audit_worker()

    # 初始化数据库
    await init_db()

    # 2026-08-25 schema 自愈：cookie_pool.save_cookie 写入 group_id/tags 列，
    # 但早期建表的 cookies 表缺这两列（UndefinedColumnError → /cookies 500）。
    # Python 侧无迁移体系，此处幂等补列；configs 表为动态配置存储，一并补齐
    # 消除每次启动的 UndefinedTableError 告警。
    try:
        from cookie_auto.core.db import get_session
        from sqlalchemy import text as _text
        async with get_session() as _s:
            await _s.execute(_text(
                'ALTER TABLE cookies ADD COLUMN IF NOT EXISTS group_id TEXT'
            ))
            await _s.execute(_text(
                "ALTER TABLE cookies ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT '{}'"
            ))
            # save_cookie 的 upsert 依赖 (platform, account_name) 唯一约束
            await _s.execute(_text(
                'CREATE UNIQUE INDEX IF NOT EXISTS uq_cookies_platform_account'
                ' ON cookies (platform, account_name)'
            ))
            # calibrate_worker 候选查询引用 cookie_publish_records.cookie_id
            await _s.execute(_text(
                'ALTER TABLE cookie_publish_records ADD COLUMN IF NOT EXISTS cookie_id TEXT'
            ))
            # 启动与重启均保留校准历史。旧版 varchar 外键在原表内转为 UUID。
            await _s.execute(_text(
                'CREATE TABLE IF NOT EXISTS cookie_data_snapshots ('
                ' id UUID PRIMARY KEY,'
                ' record_id UUID NOT NULL,'
                ' source VARCHAR NOT NULL DEFAULT \'cookie\','
                ' snapshot_at TIMESTAMPTZ DEFAULT now(),'
                ' play_count BIGINT DEFAULT 0, like_count BIGINT DEFAULT 0,'
                ' comment_count BIGINT DEFAULT 0, share_count BIGINT DEFAULT 0,'
                ' collect_count BIGINT DEFAULT 0, follower_count BIGINT DEFAULT 0,'
                ' new_follower_count_24h BIGINT DEFAULT 0, following_count BIGINT DEFAULT 0,'
                ' completion_rate DOUBLE PRECISION, engagement_rate DOUBLE PRECISION,'
                ' avg_watch_duration DOUBLE PRECISION,'
                ' raw_data TEXT, created_at TIMESTAMPTZ DEFAULT now())'
            ))
            await _s.execute(_text("""
                DO $$
                BEGIN
                    IF EXISTS (
                        SELECT 1 FROM pg_attribute
                        WHERE attrelid = 'cookie_data_snapshots'::regclass
                          AND attname = 'record_id' AND NOT attisdropped
                          AND atttypid IN ('varchar'::regtype, 'text'::regtype)
                    ) THEN
                        ALTER TABLE cookie_data_snapshots
                        ALTER COLUMN record_id TYPE uuid USING record_id::uuid;
                    END IF;
                END $$;
            """))
            await _s.execute(_text(
                'CREATE INDEX IF NOT EXISTS idx_cds_record_source_time'
                ' ON cookie_data_snapshots (record_id, source, snapshot_at DESC)'
            ))
            await _s.execute(_text(
                'CREATE TABLE IF NOT EXISTS configs ('
                ' key VARCHAR PRIMARY KEY, category VARCHAR NOT NULL DEFAULT \'cookie_auto\','
                ' value TEXT, updated_at TIMESTAMPTZ DEFAULT now())'
            ))
            await _s.commit()
    except Exception as _schema_exc:  # noqa: BLE001
        logger.warning(f"schema 自愈跳过（不影响启动）: {_schema_exc}")

    # 初始化 Redis
    from cookie_auto.core.redis_client import get_redis
    await get_redis()

    # 启动 Chromium 管理器（预热模式，不立即启动 Browser）
    await get_chromium_manager()

    # 启动定时调度器
    scheduler = get_scheduler()
    await scheduler.start()

    logger.info("Cookie 自动化子系统启动完成")
    yield

    # 优雅关闭
    logger.info("Cookie 自动化子系统关闭中...")

    # C8：排空在途后台发布任务（B1 引入），最长等待 10 秒
    from cookie_auto.workers.publish_worker import get_pending_background_tasks
    pending_background = get_pending_background_tasks()
    if pending_background:
        logger.info(
            f"C8 排水：等待 {len(pending_background)} 个在途后台发布任务"
            f"（≤10s）..."
        )
        try:
            await asyncio.wait_for(
                asyncio.gather(*pending_background, return_exceptions=True),
                timeout=10,
            )
        except asyncio.TimeoutError:
            logger.warning("C8 排水超时，剩余在途后台发布任务将被取消")

    await scheduler.stop()
    await close_chromium_manager()
    await close_redis()
    await close_db()

    logger.info("Cookie 自动化子系统已关闭")


app = FastAPI(
    title="Cookie 自动化子系统",
    description="OAuth 数据校准与降级补位通道",
    version="0.1.0",
    lifespan=lifespan,
    docs_url=None if STATIC_CONFIG.environment == "production" else "/docs",
    redoc_url=None if STATIC_CONFIG.environment == "production" else "/redoc",
    openapi_url=None if STATIC_CONFIG.environment == "production" else "/openapi.json",
)


PUBLIC_PATHS = frozenset({"/health", "/health/live", "/health/ready"})
# A1：OPTIONS 预检豁免收紧为仅健康探测路径
OPTIONS_EXEMPT_PATHS = frozenset({"/health", "/health/ready"})


@app.middleware("http")
async def require_internal_token_middleware(request: Request, call_next):
    """Protect every operational endpoint; health probes remain intentionally public.

    A1：
    - 删除"非 production 未配 token 则免鉴权"分支（fail-closed）
    - OPTIONS 豁免收紧为仅 /health、/health/ready；
      其余路径的 OPTIONS 与普通请求一样要求内部令牌
    """
    method = request.method
    path = request.url.path

    if method == "OPTIONS":
        if path in OPTIONS_EXEMPT_PATHS:
            return await call_next(request)
        # OPTIONS 且不在健康探测白名单 → 落入下方统一鉴权
    elif path in PUBLIC_PATHS:
        return await call_next(request)

    expected = STATIC_CONFIG.main_project_internal_token
    # 启动校验已保证 expected 非空且 ≥32 字节；此处无令牌/不匹配一律 401
    if not is_internal_request_authorized(
        request.headers.get("x-internal-token"), expected
    ):
        return JSONResponse(
            status_code=401,
            content={"code": 401, "message": "unauthorized", "data": None},
        )
    return await call_next(request)


@app.middleware("http")
async def limit_request_body_size(request: Request, call_next):
    """C3：请求体超过 2MB 返回 413（声明长度快速拒绝 + 实际接收兜底）。"""
    declared_length = request.headers.get("content-length")
    if (
        declared_length
        and declared_length.isdigit()
        and int(declared_length) > MAX_REQUEST_BODY_BYTES
    ):
        return JSONResponse(
            status_code=413,
            content={"code": 413, "message": "payload too large (>2MB)", "data": None},
        )

    # chunked 等无 Content-Length 场景：按实际接收字节数限制
    if not declared_length:
        received_bytes = 0

        original_receive = request._receive

        async def counting_receive():
            nonlocal received_bytes
            message = await original_receive()
            if message["type"] == "http.request":
                received_bytes += len(message.get("body", b""))
                if received_bytes > MAX_REQUEST_BODY_BYTES:
                    raise _PayloadTooLargeError()
            return message

        request._receive = counting_receive
        try:
            return await call_next(request)
        except _PayloadTooLargeError:
            return JSONResponse(
                status_code=413,
                content={"code": 413, "message": "payload too large (>2MB)", "data": None},
            )

    return await call_next(request)


class _PayloadTooLargeError(Exception):
    """内部信号：请求体超过上限（C3）。"""


# ============================================================================
# 全局异常处理（C2：回包脱敏，完整堆栈仅进服务端日志）
# ============================================================================

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    error_id = uuid.uuid4().hex[:12]
    logger.error(f"[{error_id}] 未处理异常 path={request.url.path}: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={
            "code": 500,
            "message": "内部服务器错误",
            "error_id": error_id,
            "data": None,
        },
    )


def _sanitized_error_response(exc: Exception, context: str) -> JSONResponse:
    """C2：统一的服务端错误回包（通用消息 + error_id，堆栈仅进日志）。"""
    error_id = uuid.uuid4().hex[:12]
    logger.error(f"[{error_id}] {context}: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={
            "code": 500,
            "message": "内部服务器错误",
            "error_id": error_id,
            "data": None,
        },
    )


# ============================================================================
# 健康检查端点（C1：production 仅返回最小状态，组件细节不外泄）
# ============================================================================

@app.get("/health")
async def health_check() -> Any:
    """健康检查端点。

    C1：PYTHON_ENV=production 下仅返回 {"status":"ok|degraded"}（200/503）；
    组件细节仅非生产环境返回。
    """
    from cookie_auto.core.db import check_db_health
    from cookie_auto.core.redis_client import check_redis_health

    db_healthy = await check_db_health()
    redis_healthy = await check_redis_health()
    healthy = db_healthy and redis_healthy

    if STATIC_CONFIG.environment == "production":
        return JSONResponse(
            status_code=200 if healthy else 503,
            content={"status": "ok" if healthy else "degraded"},
        )

    return {
        "status": "healthy" if healthy else "degraded",
        "components": {
            "database": "healthy" if db_healthy else "unhealthy",
            "redis": "healthy" if redis_healthy else "unhealthy",
        },
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/health/live")
async def live_check() -> dict[str, str]:
    """存活检查（仅检查进程存活）。"""
    return {"status": "alive"}


@app.get("/health/ready")
async def ready_check() -> Any:
    """就绪检查（检查是否可接收任务）。

    C1：production 下仅返回 {"status":"ok|degraded"}（200/503）。
    """
    from cookie_auto.core.db import check_db_health
    from cookie_auto.core.redis_client import check_redis_health

    db_ok = await check_db_health()
    redis_ok = await check_redis_health()

    if not (db_ok and redis_ok):
        if STATIC_CONFIG.environment == "production":
            return JSONResponse(status_code=503, content={"status": "degraded"})
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "db": db_ok, "redis": redis_ok},
        )

    if STATIC_CONFIG.environment == "production":
        return {"status": "ok"}
    return {"status": "ready"}


# ============================================================================
# Webhook 接收端点（接收主项目事件）
# ============================================================================

@app.post("/webhook/main-project")
async def receive_webhook(request: Request) -> Any:
    """接收主项目 Webhook 事件。

    签名验证：HMAC + 时间戳 + Nonce
    C3：坏 JSON 统一返回 400
    B1：ai-content-ready 触发的发布转入后台执行，立即返回 accepted
    """
    # 提取 headers 与 body（坏 JSON 统一 400，而非 500）
    headers = dict(request.headers)
    try:
        body = await request.json()
    except Exception:
        return JSONResponse(
            status_code=400,
            content={"code": 400, "message": "invalid JSON body", "data": None},
        )
    if not isinstance(body, dict):
        return JSONResponse(
            status_code=400,
            content={"code": 400, "message": "JSON body must be an object", "data": None},
        )

    # 验证签名（异步：含 nonce 重放去重）
    if not await verify_webhook_signature(body, headers):
        logger.warning("Webhook 签名验证失败")
        return JSONResponse(
            status_code=401,
            content={"code": 401, "message": "签名验证失败", "data": None},
        )

    event_type = body.get("type")
    data = body.get("data", {})

    logger.info(f"收到 Webhook 事件: {event_type}")

    # 路由事件
    if event_type == "ai-content-ready":
        # 主项目 AI 生成完成 → 触发发布（B1：后台执行 + 立即 accepted）
        from cookie_auto.uploaders.base_uploader import PublishTask
        from cookie_auto.workers.publish_worker import spawn_background_publish

        task = PublishTask(
            task_id=str(uuid.uuid4()),
            platform=data.get("platform", ""),
            account=data.get("account", ""),
            video_path=data.get("video_path", ""),
            title=data.get("title", ""),
            tags=data.get("tags"),
            scheduled_at=data.get("scheduled_at"),
            group_id=data.get("group_id"),
        )
        spawn_background_publish(task)
        return JSONResponse(
            status_code=202,
            content={
                "status": "accepted",
                "code": 202,
                "message": "accepted",
                "data": {"status": "accepted", "task_id": task.task_id},
            },
        )

    elif event_type == "assistant-command":
        # 系统助手下达指令
        return await _handle_assistant_command(data)

    else:
        logger.warning(f"未知的 Webhook 事件类型: {event_type}")
        return {"code": 200, "message": "ignored", "data": None}


async def _handle_assistant_command(data: dict[str, Any]) -> Any:
    """处理系统助手下达的指令（自然语言+结构化混合）。"""
    command = data.get("command", "")
    params = data.get("params", {})

    logger.info(f"处理助手指令: {command} params={params}")

    # 简单指令路由
    if command == "publish":
        # B1：重试等待移出请求协程 —— 后台执行并立即返回 accepted
        from cookie_auto.uploaders.base_uploader import PublishTask
        from cookie_auto.workers.publish_worker import spawn_background_publish

        task = PublishTask(
            task_id=str(uuid.uuid4()),
            platform=params.get("platform", ""),
            account=params.get("account", ""),
            video_path=params.get("video_path", ""),
            title=params.get("title", ""),
            tags=params.get("tags"),
            group_id=params.get("group_id"),
        )
        spawn_background_publish(task)
        return JSONResponse(
            status_code=202,
            content={
                "code": 202,
                "message": "accepted",
                "data": {"status": "accepted", "task_id": task.task_id},
            },
        )

    elif command == "crawl":
        from cookie_auto.crawlers.base_crawler import CrawlTask
        from cookie_auto.workers.crawl_worker import get_crawl_worker

        task = CrawlTask(
            task_id=str(uuid.uuid4()),
            platform=params.get("platform", ""),
            crawl_type=params.get("crawl_type", "search"),
            keyword=params.get("keyword"),
            creator_id=params.get("creator_id"),
            platform_note_id=params.get("platform_note_id"),
            limit=params.get("limit", 20),
            account=params.get("account"),
        )
        worker = get_crawl_worker()
        results = await worker.execute_crawl(task)
        return {"code": 200, "message": "ok", "data": {"count": len(results)}}

    elif command == "calibrate":
        from cookie_auto.workers.calibrate_worker import get_calibrate_worker
        worker = get_calibrate_worker()
        count = await worker.run_calibration_cycle()
        return {"code": 200, "message": "ok", "data": {"calibrated": count}}

    elif command == "cookie-check":
        from cookie_auto.workers.cookie_health_worker import get_cookie_health_worker
        worker = get_cookie_health_worker()
        platform = params.get("platform")
        if platform:
            report = await worker.check_platform_health(platform)
        else:
            report = await worker.daily_full_check()
        return {"code": 200, "message": "ok", "data": report}

    else:
        return {"code": 400, "message": f"未知指令: {command}", "data": None}


# ============================================================================
# 手动触发端点（前端调用）
# ============================================================================

class PublishRequest(BaseModel):
    """发布请求。

    FIX-5：添加 content_id 和 platform_account_id 字段闭合数据环。
    FIX-8：添加 SKILL_extracted 视频上传缺失能力字段。
    """
    platform: str = Field(..., description="平台名")
    account: str = Field(..., description="账号名")
    video_path: str = Field(..., description="视频路径")
    title: str = Field(..., description="标题")
    description: str = Field("", description="描述")
    tags: list[str] | None = None
    scheduled_at: str | None = None
    group_id: str | None = None

    # FIX-5：数据环关键字段
    content_id: str | None = Field(None, description="主项目内容 ID")
    platform_account_id: str | None = Field(None, description="主项目账号 ID")

    # FIX-8：SKILL_extracted 视频上传缺失能力
    cover_path: str | None = Field(None, description="封面图路径")
    thumbnail_landscape_path: str | None = Field(None, description="4:3 横版缩略图")
    thumbnail_portrait_path: str | None = Field(None, description="3:4 竖版缩略图")
    product_link: str | None = Field(None, description="douyin 产品链接")
    product_title: str | None = Field(None, description="douyin 产品标题")
    declaration: str | None = Field(None, description="douyin 声明选项")
    tid: int | None = Field(None, description="bilibili 分类 ID")
    category: str | None = Field(None, description="tencent 内容分类")
    is_draft: bool = Field(False, description="tencent 是否保存为草稿")
    short_title: str | None = Field(None, description="tencent 短标题")
    visibility: str = Field("public", description="youtube 可见性")
    playlist: str | None = Field(None, description="youtube 播放列表")

    # 笔记（图文）发布
    publish_type: str = Field("video", description="发布类型: video/note")
    note_content: str | None = Field(None, description="笔记正文")
    image_paths: list[str] | None = Field(None, description="笔记图片路径列表")
    bgm: str | None = Field(None, description="BGM 音乐名")

    @field_validator("platform", "account")
    @classmethod
    def _validate_safe_names(cls, v: str) -> str:
        # A2：platform/account 参与 cookie 文件名拼接，契约层拒绝非法字符（→422）
        return validate_safe_name(v)


class CrawlRequest(BaseModel):
    """采集请求。"""
    platform: str = Field(..., description="平台名")
    crawl_type: str = Field("search", description="采集类型: search/detail/creator/comments")
    keyword: str | None = None
    creator_id: str | None = None
    platform_note_id: str | None = None
    limit: int = Field(20, ge=1, le=100)
    account: str | None = None
    # C4 契约扩展：内容直达 URL 与分页偏移（可选，爬取器按需消费）
    content_url: str | None = Field(None, description="内容直达 URL（可选）")
    offset: int | None = Field(None, ge=0, description="分页偏移（可选）")


@app.post("/publish")
async def manual_publish(req: PublishRequest) -> JSONResponse:
    """手动触发发布。

    B1：重试等待移出请求协程 —— 创建后台任务后立即返回 accepted，
    最终结果通过 webhook（publish_success / publish_failed）回推主项目，
    可用 GET /tasks/status?task_id= 查询进度。
    """
    from cookie_auto.uploaders.base_uploader import PublishTask
    from cookie_auto.workers.publish_worker import spawn_background_publish

    task = PublishTask(
        task_id=str(uuid.uuid4()),
        platform=req.platform,
        account=req.account,
        video_path=req.video_path,
        title=req.title,
        description=req.description,
        tags=req.tags,
        scheduled_at=req.scheduled_at,
        group_id=req.group_id,
        # FIX-5：数据环关键字段
        content_id=req.content_id,
        platform_account_id=req.platform_account_id,
        # FIX-8：SKILL_extracted 视频上传缺失能力字段
        cover_path=req.cover_path,
        thumbnail_landscape_path=req.thumbnail_landscape_path,
        thumbnail_portrait_path=req.thumbnail_portrait_path,
        product_link=req.product_link,
        product_title=req.product_title,
        declaration=req.declaration,
        tid=req.tid,
        category=req.category,
        is_draft=req.is_draft,
        short_title=req.short_title,
        visibility=req.visibility,
        playlist=req.playlist,
        publish_type=req.publish_type,
        note_content=req.note_content,
        image_paths=req.image_paths,
        bgm=req.bgm,
    )
    spawn_background_publish(task)
    return JSONResponse(
        status_code=202,
        content={
            "status": "accepted",
            "code": 202,
            "message": "accepted",
            "data": {"status": "accepted", "task_id": task.task_id},
        },
    )


@app.get("/tasks/status")
async def get_task_status(task_id: str) -> Any:
    """查询后台任务状态（B1：保留任务查询语义）。"""
    from cookie_auto.workers.publish_worker import get_background_publish_status

    status = get_background_publish_status(task_id)
    if status is None:
        return JSONResponse(
            status_code=404,
            content={"code": 404, "message": "task not found", "data": None},
        )
    return {"code": 200, "message": "ok", "data": {"task_id": task_id, "status": status}}


@app.post("/crawl")
async def manual_crawl(req: CrawlRequest) -> dict[str, Any]:
    """手动触发采集。"""
    from cookie_auto.crawlers.base_crawler import CrawlTask
    from cookie_auto.workers.crawl_worker import get_crawl_worker

    task = CrawlTask(
        task_id=str(uuid.uuid4()),
        platform=req.platform,
        crawl_type=req.crawl_type,
        keyword=req.keyword,
        creator_id=req.creator_id,
        platform_note_id=req.platform_note_id,
        limit=req.limit,
        account=req.account,
        # C4 契约扩展字段透传
        content_url=req.content_url,
        offset=req.offset,
    )
    worker = get_crawl_worker()
    results = await worker.execute_crawl(task)
    return {
        "code": 200,
        "message": "ok",
        "data": {"count": len(results)},
    }


class CalibrateRequest(BaseModel):
    """校准触发请求（C4 契约兼容字段：能映射的映射，不能映射的忽略）。"""

    publish_record_id: str | None = Field(
        None, description="定向校准的发布记录 ID（当前实现按全量周期执行，记录后忽略）"
    )
    platform: str | None = Field(None, description="平台过滤（当前实现忽略）")
    account: str | None = Field(None, description="账号过滤（当前实现忽略）")
    force: bool | None = Field(None, description="强制重校准（当前实现忽略）")


@app.post("/calibrate")
async def manual_calibrate(req: CalibrateRequest | None = None) -> dict[str, Any]:
    """手动触发数据校准。

    C4：接受可选 body {publish_record_id?, platform?, account?, force?}；
    当前 worker 仅支持全量周期，未映射字段记录日志后忽略；
    不传 body 时行为与旧版完全一致（向后兼容）。
    """
    from cookie_auto.workers.calibrate_worker import get_calibrate_worker

    if req is not None and (
        req.publish_record_id or req.platform or req.account or req.force
    ):
        logger.info(
            f"calibrate 收到扩展参数（当前实现按全量周期执行）: "
            f"publish_record_id={req.publish_record_id} platform={req.platform} "
            f"account={req.account} force={req.force}"
        )
    worker = get_calibrate_worker()
    count = await worker.run_calibration_cycle()
    return {
        "code": 200,
        "message": "ok",
        "data": {"calibrated": count},
    }


# ============================================================================
# 双轨核心扩展端点（竞品监测 / 评论爬取 / 能力边界 / 健康报告）
# ============================================================================

class CompetitorRequest(BaseModel):
    """竞品监测请求。"""
    platform: str = Field(..., description="平台名")
    creator_id: str = Field(..., description="竞品创作者 ID")
    limit: int = Field(20, ge=1, le=100, description="采集数量")
    account: str | None = None


class CommentsRequest(BaseModel):
    """评论爬取请求。"""
    platform: str = Field(..., description="平台名")
    platform_note_id: str = Field(..., description="平台内容 ID")
    limit: int = Field(50, ge=1, le=200, description="评论数量")
    account: str | None = None


@app.post("/competitor")
async def competitor_monitor(req: CompetitorRequest) -> dict[str, Any]:
    """竞品监测：采集指定创作者的最新内容。

    使用场景：
        - 竞品账号追踪：定期采集竞品创作者主页，发现新内容
        - 策略变化感知：通过对比历史数据识别竞品策略调整
        - 数据飙升预警：监测到互动数据异常时触发告警
    """
    from cookie_auto.crawlers.base_crawler import CrawlTask
    from cookie_auto.workers.crawl_worker import get_crawl_worker

    task = CrawlTask(
        task_id=str(uuid.uuid4()),
        platform=req.platform,
        crawl_type="creator",
        creator_id=req.creator_id,
        limit=req.limit,
        account=req.account,
    )
    worker = get_crawl_worker()
    results = await worker.execute_crawl(task)

    # Webhook 通知（竞品类事件）
    from cookie_auto.core.redis_client import publish_webhook_event
    await publish_webhook_event(
        "competitor-new-content",
        {
            "platform": req.platform,
            "creator_id": req.creator_id,
            "new_content_count": len(results),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
    )

    return {
        "code": 200,
        "message": "ok",
        "data": {
            "count": len(results),
            "items": [
                {
                    "platform_note_id": r.platform_note_id,
                    "title": r.title,
                    "author_name": r.author_name,
                    "like_count": r.like_count,
                    "comment_count": r.comment_count,
                    "share_count": r.share_count,
                    "publish_time": r.publish_time,
                }
                for r in results
            ],
        },
    }


@app.post("/comments")
async def crawl_comments(req: CommentsRequest) -> dict[str, Any]:
    """评论爬取：采集指定内容的评论列表。

    使用场景：
        - 舆情分析：评论情感分析（调主项目 AI）
        - 负面预警：检测到负面评论时触发告警
        - 用户反馈：挖掘用户需求与痛点
    """
    from cookie_auto.crawlers.base_crawler import CrawlTask
    from cookie_auto.workers.crawl_worker import get_crawl_worker

    task = CrawlTask(
        task_id=str(uuid.uuid4()),
        platform=req.platform,
        crawl_type="comments",
        platform_note_id=req.platform_note_id,
        limit=req.limit,
        account=req.account,
    )
    worker = get_crawl_worker()
    results = await worker.execute_crawl(task)

    # 评论采集返回 CrawlResult 列表（仅填充 comments 字段）
    all_comments: list[dict[str, Any]] = []
    for r in results:
        all_comments.extend(r.comments or [])

    return {
        "code": 200,
        "message": "ok",
        "data": {
            "count": len(all_comments),
            "comments": all_comments,
        },
    }


@app.get("/capability")
async def get_capability_boundary(platform: str | None = None) -> dict[str, Any]:
    """查询 OAuth vs Cookie 能力边界（用于双轨核心路由决策）。

    返回每个平台的能力边界配置：
        - publish: OAuth 是否支持发布
        - fetch_data: OAuth 是否支持数据获取
        - comments: OAuth 是否支持评论采集（通常 False，走 Cookie）
        - competitor: OAuth 是否支持竞品监测（通常 False，走 Cookie）
    """
    from cookie_auto.core.config import get_dynamic_config

    config = await get_dynamic_config()
    capabilities = config.platform_oauth_capabilities

    if platform:
        cap = capabilities.get(platform)
        if not cap:
            return {"code": 404, "message": f"未知平台: {platform}", "data": None}
        return {"code": 200, "message": "ok", "data": {"platform": platform, "capabilities": cap}}

    return {"code": 200, "message": "ok", "data": {"capabilities": capabilities}}


@app.put("/capability")
async def update_capability_boundary(
    platform: str,
    publish: bool | None = None,
    fetch_data: bool | None = None,
    comments: bool | None = None,
    competitor: bool | None = None,
) -> Any:
    """更新平台能力边界配置（运营手动调整）。

    配置变更后 5 分钟内生效（由动态配置刷新机制保证）。
    """
    from sqlalchemy import text
    from cookie_auto.core.db import get_session

    updates: dict[str, bool] = {}
    if publish is not None:
        updates["publish"] = publish
    if fetch_data is not None:
        updates["fetch_data"] = fetch_data
    if comments is not None:
        updates["comments"] = comments
    if competitor is not None:
        updates["competitor"] = competitor

    if not updates:
        return {"code": 400, "message": "未提供更新字段", "data": None}

    try:
        async with get_session() as session:
            # 读取现有配置
            result = await session.execute(
                text("""
                    SELECT value FROM configs
                    WHERE key = 'cookie_auto.platform_oauth_capabilities'
                    AND category = 'cookie_auto'
                """)
            )
            row = result.fetchone()
            import json as _json
            capabilities: dict[str, dict[str, bool]] = (
                _json.loads(row[0]) if row else {}
            )

            # 更新指定平台
            if platform not in capabilities:
                capabilities[platform] = {
                    "publish": False,
                    "fetch_data": False,
                    "comments": False,
                    "competitor": False,
                }
            capabilities[platform].update(updates)

            # 写回数据库
            await session.execute(
                text("""
                    INSERT INTO configs (key, value, category, updated_at)
                    VALUES ('cookie_auto.platform_oauth_capabilities', :value, 'cookie_auto', :now)
                    ON CONFLICT (key) DO UPDATE SET value = :value, updated_at = :now
                """),
                {
                    "value": _json.dumps(capabilities, ensure_ascii=False),
                    "now": datetime.now(timezone.utc),
                },
            )

        return {
            "code": 200,
            "message": "ok",
            "data": {
                "platform": platform,
                "capabilities": capabilities[platform],
                "note": "配置将在 5 分钟内生效",
            },
        }
    except Exception as exc:
        # C2：不把 str(exc) 回给客户端
        return _sanitized_error_response(exc, "更新能力边界配置失败")


@app.get("/health/report")
async def health_report() -> dict[str, Any]:
    """子系统健康报告（综合 DB/Redis/Cookie 池/任务状态）。"""
    from sqlalchemy import text
    from cookie_auto.core.db import check_db_health, get_session
    from cookie_auto.core.redis_client import check_redis_health

    db_ok = await check_db_health()
    redis_ok = await check_redis_health()

    # Cookie 池统计
    cookie_stats: dict[str, Any] = {"total": 0, "valid": 0, "invalid": 0, "by_platform": {}}
    if db_ok:
        try:
            async with get_session() as session:
                result = await session.execute(
                    text("""
                        SELECT platform, status, COUNT(*) as cnt
                        FROM cookies GROUP BY platform, status
                    """)
                )
                for row in result.fetchall():
                    p, s, c = row[0], row[1], row[2]
                    cookie_stats["by_platform"].setdefault(p, {"valid": 0, "invalid": 0})
                    if s == "valid":
                        cookie_stats["valid"] += c
                        cookie_stats["by_platform"][p]["valid"] = c
                    else:
                        cookie_stats["invalid"] += c
                        cookie_stats["by_platform"][p]["invalid"] = c
                    cookie_stats["total"] += c
        except Exception:
            pass

    # 上传器/采集器注册情况
    try:
        from cookie_auto.uploaders.registry import get_uploader_registry
        from cookie_auto.crawlers.registry import get_crawler_registry
        uploader_platforms = get_uploader_registry().list_supported_platforms()
        crawler_platforms = get_crawler_registry().list_supported_platforms()
    except Exception:
        uploader_platforms = []
        crawler_platforms = []

    return {
        "code": 200,
        "message": "ok",
        "data": {
            "status": "healthy" if (db_ok and redis_ok) else "degraded",
            "components": {
                "database": "healthy" if db_ok else "unhealthy",
                "redis": "healthy" if redis_ok else "unhealthy",
            },
            "cookie_pool": cookie_stats,
            "uploaders": {"registered_platforms": uploader_platforms},
            "crawlers": {"registered_platforms": crawler_platforms},
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
    }


# ============================================================================
# Cookie 管理端点
# ============================================================================

class CookieSaveRequest(BaseModel):
    """Cookie 保存请求。"""
    platform: str
    account: str
    cookie_json: str
    group_id: str | None = None
    tags: list[str] | None = None

    @field_validator("platform", "account")
    @classmethod
    def _validate_safe_names(cls, v: str) -> str:
        # A2：契约层拒绝参与文件名拼接的非法字符（→422）
        return validate_safe_name(v)


class OAuthSnapshotRequest(BaseModel):
    """OAuth 数据快照请求（FIX-7：闭合校准环）。

    主项目 OAuth 发布成功后，调用此端点记录基线数据。
    Cookie 子系统会：
    1. 在 cookie_publish_records 表创建一条记录（source=oauth）
    2. 在 cookie_data_snapshots 表写入 OAuth 初始数据快照
    3. 后续校准 worker 会用 Cookie 数据与此快照对比
    """
    platform: str = Field(..., description="平台名")
    account: str = Field(..., description="账号名")
    content_id: str = Field(..., description="主项目内容 ID")
    platform_content_id: str = Field(..., description="平台返回的内容 ID")
    platform_content_url: str | None = Field(None, description="平台内容 URL")
    title: str = Field(..., description="标题")
    video_path: str = Field("", description="视频路径")
    tags: list[str] | None = None
    published_at: str = Field(..., description="发布时间 ISO 8601")
    # OAuth 初始数据（发布后立即获取，作为基线）
    initial_play_count: int = Field(0, description="初始播放数")
    initial_like_count: int = Field(0, description="初始点赞数")
    initial_comment_count: int = Field(0, description="初始评论数")
    initial_share_count: int = Field(0, description="初始分享数")
    initial_collect_count: int = Field(0, description="初始收藏数")
    initial_follower_count: int = Field(0, description="初始粉丝数")

    @field_validator("platform", "account")
    @classmethod
    def _validate_safe_names(cls, v: str) -> str:
        # A2：契约层拒绝参与文件名拼接的非法字符（→422）
        return validate_safe_name(v)

    @field_validator("published_at")
    @classmethod
    def _validate_published_at(cls, v: str) -> datetime:
        # C3：解析移入 pydantic 校验，非法值直接 422
        try:
            return datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        except Exception as exc:
            raise ValueError(f"published_at 不是合法的 ISO 8601 时间: {v!r}") from exc


@app.post("/oauth-snapshot")
async def record_oauth_snapshot(req: OAuthSnapshotRequest) -> Any:
    """记录 OAuth 发布基线数据（FIX-7：闭合校准环）。

    设计意图：
        - 主项目 OAuth 发布成功后调用此端点
        - 在 cookie_publish_records 表创建记录（source=oauth）
        - 在 cookie_data_snapshots 表写入 OAuth 初始数据快照
        - 后续校准 worker 用 Cookie 数据与此快照对比

    信息时效: 截至 2026-07-28
    """
    import json as _json
    from sqlalchemy import text
    from cookie_auto.core.db import get_session

    publish_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    # C3：req.published_at 已经过 pydantic 校验，此处为 datetime
    published_at: datetime = req.published_at

    try:
        async with get_session() as session:
            # 1. 在 cookie_publish_records 表创建记录
            await session.execute(
                text("""
                    INSERT INTO cookie_publish_records
                    (id, source, cookie_id, platform, account_name, content_id,
                     video_path, title, tags, publish_strategy, scheduled_at,
                     published_at, status, platform_content_id, platform_content_url,
                     error_message, retry_count, created_at)
                    VALUES
                    (:id, 'oauth', NULL, :platform, :account, :content_id,
                     :video_path, :title, :tags, 'immediate', NULL,
                     :published_at, 'success', :platform_content_id, :platform_content_url,
                     NULL, 0, :created_at)
                """),
                {
                    "id": publish_id,
                    "platform": req.platform,
                    "account": req.account,
                    "content_id": req.content_id,
                    "video_path": req.video_path,
                    "title": req.title,
                    "tags": req.tags or [],
                    "published_at": published_at,
                    "platform_content_id": req.platform_content_id,
                    "platform_content_url": req.platform_content_url,
                    "created_at": now,
                },
            )

            # 2. 在 cookie_data_snapshots 表写入 OAuth 初始数据快照
            snapshot_id = str(uuid.uuid4())
            await session.execute(
                text("""
                    INSERT INTO cookie_data_snapshots
                    (id, record_id, source, snapshot_at,
                     play_count, like_count, comment_count, share_count, collect_count,
                     follower_count, new_follower_count_24h, following_count,
                     completion_rate, engagement_rate, avg_watch_duration,
                     raw_data, created_at)
                    VALUES
                    (:id, :record_id, 'oauth', :snapshot_at,
                     :play_count, :like_count, :comment_count, :share_count, :collect_count,
                     :follower_count, 0, 0,
                     0.0, 0.0, 0.0,
                     :raw_data, :created_at)
                """),
                {
                    "id": snapshot_id,
                    "record_id": publish_id,
                    "snapshot_at": now,
                    "play_count": req.initial_play_count,
                    "like_count": req.initial_like_count,
                    "comment_count": req.initial_comment_count,
                    "share_count": req.initial_share_count,
                    "collect_count": req.initial_collect_count,
                    "follower_count": req.initial_follower_count,
                    # C6：dict 参数统一先 json.dumps（与 pg_store 口径一致）
                    "raw_data": _json.dumps(
                        {
                            "source": "oauth_baseline",
                            "platform_content_id": req.platform_content_id,
                            "recorded_at": now.isoformat(),
                        },
                        ensure_ascii=False,
                        default=str,
                    ),
                    "created_at": now,
                },
            )

        logger.info(
            f"OAuth 快照已记录: platform={req.platform} content_id={req.content_id} "
            f"platform_content_id={req.platform_content_id} publish_id={publish_id}"
        )

        return {
            "code": 200,
            "message": "ok",
            "data": {
                "publish_id": publish_id,
                "snapshot_id": snapshot_id,
            },
        }
    except Exception as exc:
        # C2：完整堆栈仅进日志，回包只给通用消息 + error_id
        return _sanitized_error_response(exc, f"记录 OAuth 快照失败 platform={req.platform}")


@app.post("/cookies")
async def save_cookie(req: CookieSaveRequest) -> dict[str, Any]:
    """保存 Cookie（扫码登录成功后调用）。"""
    from cookie_auto.uploaders.cookie_pool import get_cookie_pool
    cookie_pool = get_cookie_pool()
    cookie_id = await cookie_pool.save_cookie(
        platform=req.platform,
        account=req.account,
        cookie_json=req.cookie_json,
        group_id=req.group_id,
        tags=req.tags,
    )
    return {"code": 200, "message": "ok", "data": {"cookie_id": cookie_id}}


@app.get("/cookies/check")
async def check_cookie(platform: str, account: str) -> dict[str, Any]:
    """检测 Cookie 有效性。"""
    from cookie_auto.uploaders.cookie_pool import get_cookie_pool
    cookie_pool = get_cookie_pool()
    is_valid = await cookie_pool.check_cookie_realtime(platform, account, force_refresh=True)
    return {"code": 200, "message": "ok", "data": {"valid": is_valid}}


@app.get("/cookies")
async def list_cookies(platform: str | None = None) -> dict[str, Any]:
    """列出所有 Cookie。"""
    from sqlalchemy import text
    from cookie_auto.core.db import get_session

    async with get_session() as session:
        if platform:
            result = await session.execute(
                text("""
                    SELECT id, platform, account_name, status, last_check_at,
                           last_publish_at, last_crawl_at, group_id, tags, created_at
                    FROM cookies WHERE platform = :platform
                    ORDER BY created_at DESC
                """),
                {"platform": platform},
            )
        else:
            result = await session.execute(
                text("""
                    SELECT id, platform, account_name, status, last_check_at,
                           last_publish_at, last_crawl_at, group_id, tags, created_at
                    FROM cookies ORDER BY created_at DESC
                """)
            )
        cookies = [
            {
                "id": row[0],
                "platform": row[1],
                "account_name": row[2],
                "status": row[3],
                "last_check_at": row[4],
                "last_publish_at": row[5],
                "last_crawl_at": row[6],
                "group_id": row[7],
                "tags": row[8],
                "created_at": row[9],
            }
            for row in result.fetchall()
        ]

    return {"code": 200, "message": "ok", "data": {"items": cookies, "total": len(cookies)}}


# ============================================================================
# 契约兼容别名路由（C4：内部 token 鉴权同其他端点；均为新增，不动旧路由）
# ============================================================================

class CookieCheckRequest(BaseModel):
    """别名路由请求体：{platform, account}。"""

    platform: str = Field(..., description="平台名")
    account: str = Field(..., description="账号名")

    @field_validator("platform", "account")
    @classmethod
    def _validate_safe_names(cls, v: str) -> str:
        return validate_safe_name(v)


@app.post("/cookie/check")
async def cookie_check_alias(req: CookieCheckRequest) -> dict[str, Any]:
    """POST /cookie/check —— 与 GET /cookies/check 同构结果的别名形式（复用现有检查逻辑）。"""
    from cookie_auto.uploaders.cookie_pool import get_cookie_pool
    cookie_pool = get_cookie_pool()
    is_valid = await cookie_pool.check_cookie_realtime(
        req.platform, req.account, force_refresh=True
    )
    return {"code": 200, "message": "ok", "data": {"valid": is_valid}}


@app.post("/cookie/login")
async def cookie_login_alias(req: CookieCheckRequest) -> JSONResponse:
    """POST /cookie/login —— 内部暂无扫码登录 HTTP 流程能力，固定返回 501 契约码。"""
    logger.info(
        f"/cookie/login 收到请求但登录流程未实现: "
        f"platform={req.platform} account={req.account}"
    )
    return JSONResponse(
        status_code=501,
        content={
            "code": "LOGIN_FLOW_NOT_IMPLEMENTED",
            "message": "扫码登录流程未实现，请通过运营后台保存 Cookie",
            "data": {"platform": req.platform, "account": req.account},
        },
    )


@app.get("/cookie/login/status")
async def cookie_login_status_alias(task_id: str) -> JSONResponse:
    """GET /cookie/login/status?task_id= —— 登录流程未实现，状态查询同语义返回 501。"""
    return JSONResponse(
        status_code=501,
        content={
            "code": "LOGIN_FLOW_NOT_IMPLEMENTED",
            "message": "扫码登录流程未实现，无登录任务状态可查",
            "data": {"task_id": task_id, "state": "unsupported"},
        },
    )


# ============================================================================
# 启动入口
# ============================================================================

if __name__ == "__main__":
    import uvicorn

    from cookie_auto.core.mtls import build_uvicorn_ssl_args

    uvicorn.run(
        "api.main:app",
        host="0.0.0.0",
        port=STATIC_CONFIG.api_port,
        reload=STATIC_CONFIG.environment == "development",
        log_level="info",
        # A4：production 下注入 ssl_certfile/ssl_keyfile/ca_certs 并要求客户端证书；
        # 开发环境返回空 dict（纯 HTTP + WARN）
        **build_uvicorn_ssl_args(),
    )
