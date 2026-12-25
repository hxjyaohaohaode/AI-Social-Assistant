"""workers / uploaders 关键路径契约测试（Task 6.1.3 / P1-11.4）。

覆盖点：
  1. workers 包五个 Worker 全部可导入且单例 getter 幂等（依赖注入无顶层副作用）
  2. PublishTask / PublishResult 数据契约：默认值与 FIX-5 数据环字段

信息时效：截至 2026-08-14
"""

from __future__ import annotations

# workers 内部为相对导入（from ..core.config import ...），而 cookie-auto 根目录名
# 含连字符不可作为包名导入 —— 注册等价命名空间包 cookie_auto 使相对导入可解析
import sys
import types
from pathlib import Path

_ROOT = Path(__file__).resolve().parent.parent
if "cookie_auto" not in sys.modules:
    _pkg = types.ModuleType("cookie_auto")
    _pkg.__path__ = [str(_ROOT)]  # type: ignore[attr-defined]
    sys.modules["cookie_auto"] = _pkg

from cookie_auto.workers import (
    CalibrateWorker,
    CookieHealthWorker,
    CrawlWorker,
    PublishWorker,
    SchedulerService,
    get_calibrate_worker,
    get_cookie_health_worker,
    get_crawl_worker,
    get_publish_worker,
    get_scheduler,
)
from cookie_auto.uploaders.base_uploader import PublishResult, PublishTask


def test_all_workers_importable_and_singletons() -> None:
    """五个 Worker 可导入；getter 返回同一实例（进程内单例）。"""
    assert get_calibrate_worker() is get_calibrate_worker()
    assert get_publish_worker() is get_publish_worker()
    assert get_crawl_worker() is get_crawl_worker()
    assert get_cookie_health_worker() is get_cookie_health_worker()
    assert get_scheduler() is get_scheduler()

    # 类型锚定：防 getter 张冠李戴
    assert isinstance(get_calibrate_worker(), CalibrateWorker)
    assert isinstance(get_publish_worker(), PublishWorker)
    assert isinstance(get_crawl_worker(), CrawlWorker)
    assert isinstance(get_cookie_health_worker(), CookieHealthWorker)
    assert isinstance(get_scheduler(), SchedulerService)


def test_publish_task_defaults_and_data_loop_fields() -> None:
    """PublishTask 默认值与 FIX-5 数据环字段（content_id/platform_account_id）。"""
    task = PublishTask(
        task_id="t-1",
        platform="douyin",
        account="acc-1",
        video_path="/tmp/v.mp4",
        title="标题",
    )
    assert task.description == ""
    assert task.tags is None
    assert task.account_level == "main"
    assert task.content_id is None
    assert task.platform_account_id is None
    assert task.scheduled_at is None


def test_publish_result_contract() -> None:
    """PublishResult 最小构造与完整构造。"""
    minimal = PublishResult(success=True)
    assert minimal.platform_content_id is None
    assert minimal.duration_ms == 0

    full = PublishResult(
        success=False,
        platform_content_id="x",
        platform_content_url="https://example.com/x",
        error_message="cookie 失效",
        raw_response={"code": 401},
        duration_ms=1234,
    )
    assert full.success is False
    assert full.raw_response == {"code": 401}
