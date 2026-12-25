"""C4 别名路由 + C1/C3 API 加固契约冒烟测试（F1，httpx AsyncClient + ASGI）。

覆盖点：
  1. 内部 token 鉴权：无 token / 错误 token → 401（fail-closed）
  2. POST /cookie/check：有 token → 200 且复用现有检查逻辑（同构结果）
  3. POST /cookie/login 与 GET /cookie/login/status：→ 501 LOGIN_FLOW_NOT_IMPLEMENTED
  4. OPTIONS 豁免收紧：仅 /health、/health/ready；/health/live 的 OPTIONS 需鉴权
  5. C3：请求体 >2MB → 413；坏 JSON → 400；published_at 非法 → 422
  6. B1：POST /publish → 202 {"status":"accepted", ...}
  7. C1：production 下 /health 仅返回 {"status":"ok|degraded"}

信息时效：截至 2026-08-22
"""

from __future__ import annotations

import sys
import types
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

# 与 tests/test_workers_contract.py 相同的命名空间包注册模式
_ROOT = Path(__file__).resolve().parent.parent
if "cookie_auto" not in sys.modules:
    _pkg = types.ModuleType("cookie_auto")
    _pkg.__path__ = [str(_ROOT)]  # type: ignore[attr-defined]
    sys.modules["cookie_auto"] = _pkg

import cookie_auto.api.main as am  # noqa: E402
from cookie_auto.workers import publish_worker as pw  # noqa: E402

TOKEN = "test-internal-token-0123456789abcdef"  # ≥32 字节
AUTH_HEADERS = {"x-internal-token": TOKEN}


@pytest.fixture()
def client(monkeypatch) -> httpx.AsyncClient:
    """ASGI 内存客户端（不触发 lifespan，无需 DB/Redis）。"""
    monkeypatch.setattr(
        am,
        "STATIC_CONFIG",
        SimpleNamespace(
            main_project_internal_token=TOKEN,
            environment="development",
        ),
        raising=True,
    )
    transport = httpx.ASGITransport(app=am.app)
    return httpx.AsyncClient(transport=transport, base_url="http://test")


@pytest.fixture()
def mock_cookie_pool(monkeypatch):
    """绕开真实 DB：直接打桩 CookiePool.check_cookie_realtime。"""
    from cookie_auto.uploaders.cookie_pool import CookiePool

    async def fake_check(self, platform, account, force_refresh=False):
        return True

    monkeypatch.setattr(CookiePool, "check_cookie_realtime", fake_check)


@pytest.mark.asyncio
async def test_no_token_rejected_401(client) -> None:
    response = await client.post(
        "/cookie/check", json={"platform": "douyin", "account": "acc"}
    )
    assert response.status_code == 401
    assert response.json()["code"] == 401


@pytest.mark.asyncio
async def test_wrong_token_rejected_401(client) -> None:
    response = await client.post(
        "/cookie/check",
        json={"platform": "douyin", "account": "acc"},
        headers={"x-internal-token": "wrong-token-value-0123456789abcdef"},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_cookie_check_alias_200_with_token(client, mock_cookie_pool) -> None:
    """POST /cookie/check 复用现有检查逻辑并返回同构结果。"""
    response = await client.post(
        "/cookie/check",
        json={"platform": "douyin", "account": "acc"},
        headers=AUTH_HEADERS,
    )
    assert response.status_code == 200
    body = response.json()
    assert body == {"code": 200, "message": "ok", "data": {"valid": True}}


@pytest.mark.asyncio
async def test_cookie_login_alias_501(client) -> None:
    response = await client.post(
        "/cookie/login",
        json={"platform": "douyin", "account": "acc"},
        headers=AUTH_HEADERS,
    )
    assert response.status_code == 501
    assert response.json()["code"] == "LOGIN_FLOW_NOT_IMPLEMENTED"


@pytest.mark.asyncio
async def test_cookie_login_status_alias_501(client) -> None:
    response = await client.get(
        "/cookie/login/status", params={"task_id": "abc"}, headers=AUTH_HEADERS
    )
    assert response.status_code == 501
    body = response.json()
    assert body["code"] == "LOGIN_FLOW_NOT_IMPLEMENTED"
    assert body["data"]["task_id"] == "abc"


@pytest.mark.asyncio
async def test_options_exemption_tightened(client) -> None:
    """A1：OPTIONS 豁免收紧为仅 /health、/health/ready。"""
    # /health/live 不在豁免名单 → 无 token 的 OPTIONS 也必须 401
    response = await client.options("/health/live")
    assert response.status_code == 401

    # GET 健康探测保持公开
    response = await client.get("/health/live")
    assert response.status_code == 200
    assert response.json() == {"status": "alive"}


@pytest.mark.asyncio
async def test_publish_returns_accepted_202(client, monkeypatch) -> None:
    """B1：发布请求转入后台执行，立即返回 accepted。"""
    spawned: list[str] = []

    def fake_spawn(task):
        spawned.append(task.task_id)
        return None

    monkeypatch.setattr(pw, "spawn_background_publish", fake_spawn)

    response = await client.post(
        "/publish",
        json={
            "platform": "douyin",
            "account": "acc1",
            "video_path": "/tmp/v.mp4",
            "title": "标题",
        },
        headers=AUTH_HEADERS,
    )
    assert response.status_code == 202
    body = response.json()
    assert body["status"] == "accepted"
    assert body["data"]["task_id"] in spawned


@pytest.mark.asyncio
async def test_publish_invalid_account_422(client) -> None:
    """A2/C4：穿越账号在契约层即被拒绝（pydantic validator → 422）。"""
    response = await client.post(
        "/publish",
        json={
            "platform": "../../evil",
            "account": "acc1",
            "video_path": "/tmp/v.mp4",
            "title": "标题",
        },
        headers=AUTH_HEADERS,
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_oversized_body_413(client) -> None:
    """C3：请求体超过 2MB 返回 413。"""
    response = await client.post(
        "/cookies",
        content=b"x" * (2 * 1024 * 1024 + 1),
        headers={**AUTH_HEADERS, "content-type": "application/json"},
    )
    assert response.status_code == 413


@pytest.mark.asyncio
async def test_webhook_bad_json_400(client) -> None:
    """C3：坏 JSON 统一 400 而非 500。"""
    response = await client.post(
        "/webhook/main-project",
        content=b"{not-valid-json",
        headers={**AUTH_HEADERS, "content-type": "application/json"},
    )
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_oauth_snapshot_bad_published_at_422(client) -> None:
    """C3：published_at 解析移入 pydantic 校验，非法值 422。"""
    response = await client.post(
        "/oauth-snapshot",
        json={
            "platform": "douyin",
            "account": "acc",
            "content_id": "c-1",
            "platform_content_id": "p-1",
            "title": "标题",
            "published_at": "not-a-timestamp",
        },
        headers=AUTH_HEADERS,
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_production_health_minimal_payload(client) -> None:
    """C1：production 下 /health 仅返回 {"status":"ok|degraded"}（无组件细节）。

    测试环境未初始化 DB/Redis → degraded → 503。
    """
    monkeypatch_stub = SimpleNamespace(
        main_project_internal_token=TOKEN,
        environment="production",
    )
    # 直接改写模块级引用（client fixture 已注入 development 版本）
    original = am.STATIC_CONFIG
    am.STATIC_CONFIG = monkeypatch_stub
    try:
        response = await client.get("/health")
    finally:
        am.STATIC_CONFIG = original

    assert response.status_code == 503
    body = response.json()
    assert body == {"status": "degraded"}
    assert "components" not in body
