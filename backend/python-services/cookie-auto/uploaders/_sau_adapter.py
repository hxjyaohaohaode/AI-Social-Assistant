"""social-auto-upload 适配器基类（P2-1：闭合数据环）。

设计要点：
- 把 cookie_json 字符串写入临时文件（Playwright storage_state 格式）
- 调用 sau 的 uploader.upload() 执行发布
- 解析 sau 内部异常，转换为统一的 PublishResult
- 支持 cookie 校验和登录二维码生成
- 自动清理临时文件
- **P2-1：上传后通过 Playwright 抓取 content_id 闭合数据环**

P2-1 数据环闭合策略（核心）：
    sau 的 uploader.main() 完成上传后会关闭浏览器，无法直接拿到页面 URL。
    采用"上传后回查"策略：
        1. sau 调用 main() 完成上传
        2. adapter 通过 ChromiumManager 启动新浏览器会话（复用 cookie）
        3. 访问平台"我的主页"
        4. 找到最新发布的内容（按时间排序的第一条）
        5. 提取 content_id 和 URL
        6. 与 task.title 做相似度校验，确保是刚发布的内容（防止抓到旧内容）

    容错策略：
        - 抓取失败不阻断发布成功（发布已成功，只是缺 content_id）
        - 失败时由 calibrate_worker 的 _fetch_real_data_by_title_fallback 兜底
        - 重试 3 次，每次间隔 2 秒（等待平台索引内容）

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import asyncio
import json
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any

from ..core.logger import audit_log, logger
from ..libs.sau import ensure_cookies_dir, get_sau_root
from .base_uploader import BaseUploader, PublishResult, PublishTask
from ..tools.utils import ensure_path_within, validate_safe_name


class SauAdapterBase(BaseUploader):
    """social-auto-upload 适配器基类。

    子类需要实现以下方法：
        _get_sau_uploader_class() -> type
        _build_sau_uploader_kwargs(task, account_file) -> dict
        _get_sau_cookie_auth_func() -> callable
        _get_sau_cookie_gen_func() -> callable
        _get_profile_url(task, cookies_list) -> str | None           # P2-1
        _parse_latest_content_from_profile(page, task) -> tuple      # P2-1
    """

    platform: str = ""
    # sau 模块路径（子类覆盖）
    sau_module_path: str = ""

    def __init__(self) -> None:
        self._cookies_dir = ensure_cookies_dir(self.platform)
        self._current_task: PublishTask | None = None

    # ========================================================================
    # BaseUploader 接口实现
    # ========================================================================

    async def publish(self, task: PublishTask, cookie_json: str) -> PublishResult:
        """执行发布（P2-1：上传后抓取 content_id 闭合数据环）。

        调用链路：
            1. 写 cookie 到临时文件（Playwright storage_state 格式）
            2. 动态 import sau uploader 类
            3. 实例化 uploader（参数由子类 _build_sau_uploader_kwargs 提供）
            4. 调用 uploader.main() —— sau 约定的统一入口
               （main 内部会启动 playwright 并调 upload(playwright)）
            5. **P2-1：成功后通过 Playwright 抓取 content_id（核心闭环）**
            6. 从文件回读更新后的 cookie
            7. 失败抛异常由上层 worker 处理重试
        """
        import time as _time

        start_time = _time.time()
        self._current_task = task
        account_file = await self._write_cookie_to_file(task.account, cookie_json)

        try:
            # 动态 import sau 模块
            uploader_cls = await self._get_sau_uploader_class()
            uploader_kwargs = await self._build_sau_uploader_kwargs(task, str(account_file))

            # 创建 uploader 实例
            uploader = uploader_cls(**uploader_kwargs)

            # 调用 sau uploader 的统一入口
            await self._invoke_sau_upload(uploader)

            duration_ms = int((_time.time() - start_time) * 1000)

            # ============================================================
            # P2-1：上传后通过 Playwright 抓取 content_id 闭合数据环
            # ============================================================
            # sau 的 upload 成功返回 None，失败抛异常
            # 关键：sau 不返回 platform_content_id，必须主动抓取
            # 策略：通过 ChromiumManager 启动浏览器，访问"我的主页"，
            #       找到最新发布的内容，提取 content_id 和 URL
            # ============================================================
            content_id: str | None = None
            content_url: str | None = None

            try:
                content_id, content_url = await self._extract_content_id_after_publish(
                    task, cookie_json
                )

                if content_id:
                    logger.info(
                        f"[{self.platform}] P2-1 抓取 content_id 成功: "
                        f"account={task.account} content_id={content_id} url={content_url}"
                    )
                else:
                    # 抓取失败不阻断发布成功，由 calibrate_worker 兜底
                    logger.warning(
                        f"[{self.platform}] P2-1 抓取 content_id 失败，"
                        f"将由 calibrate_worker 标题反查兜底: account={task.account}"
                    )
            except Exception as exc:
                # 抓取异常不阻断发布成功
                logger.warning(
                    f"[{self.platform}] P2-1 抓取 content_id 异常: {exc}",
                    exc_info=True,
                )

            result = PublishResult(
                success=True,
                platform_content_id=content_id,
                platform_content_url=content_url,
                duration_ms=duration_ms,
            )

            # 更新 cookie 文件（sau 内部会写回 storage_state）
            await self._update_cookie_from_file(task.account, account_file)

            return result

        except Exception as exc:
            duration_ms = int((_time.time() - start_time) * 1000)
            logger.error(f"[{self.platform}] 发布失败: {exc}", exc_info=True)
            return PublishResult(
                success=False,
                error_message=str(exc),
                duration_ms=duration_ms,
            )
        finally:
            # 不立即删除 cookie 文件（sau 内部会更新），保留供下次复用
            # 但要清理过期的临时文件
            await self._cleanup_old_temp_files()

    async def check_cookie_valid(self, cookie_json: str) -> bool:
        """检测 Cookie 有效性。"""
        if not cookie_json:
            return False

        try:
            # 写入临时文件
            temp_account = self._cookies_dir / f"_check_{uuid.uuid4().hex[:8]}.json"
            temp_account.write_text(cookie_json, encoding="utf-8")

            try:
                cookie_auth = await self._get_sau_cookie_auth_func()
                return await cookie_auth(str(temp_account))
            finally:
                if temp_account.exists():
                    temp_account.unlink(missing_ok=True)
        except Exception as exc:
            logger.warning(f"[{self.platform}] Cookie 校验异常: {exc}")
            return False

    async def generate_login_qrcode(self) -> str | None:
        """生成登录二维码。

        Returns:
            二维码图片的 base64 data URL 或 None
        """
        try:
            cookie_gen_func = await self._get_sau_cookie_gen_func()
            account_file = self._cookies_dir / f"login_{uuid.uuid4().hex[:8]}.json"

            # sau 的 cookie_gen 函数接受 qrcode_callback 回调
            qrcode_data: dict[str, str] = {}

            async def qrcode_callback(payload: dict) -> None:
                qrcode_data.update(payload)

            result = await cookie_gen_func(
                str(account_file),
                qrcode_callback=qrcode_callback,
            )

            if isinstance(result, dict) and result.get("success"):
                return qrcode_data.get("image_data_url")
            return None
        except Exception as exc:
            logger.error(f"[{self.platform}] 生成登录二维码失败: {exc}", exc_info=True)
            return None

    # ========================================================================
    # 子类必须实现的抽象方法
    # ========================================================================

    async def _get_sau_uploader_class(self) -> type:
        """返回 sau uploader 类（如 DouYinVideo）。"""
        raise NotImplementedError

    async def _build_sau_uploader_kwargs(
        self,
        task: PublishTask,
        account_file: str,
    ) -> dict[str, Any]:
        """构建 sau uploader 构造参数。"""
        raise NotImplementedError

    async def _get_sau_cookie_auth_func(self):
        """返回 sau 的 cookie 校验函数。"""
        raise NotImplementedError

    async def _get_sau_cookie_gen_func(self):
        """返回 sau 的 cookie 生成（扫码登录）函数。"""
        raise NotImplementedError

    # ========================================================================
    # P2-1：上传后抓取 content_id（核心：闭合数据环）
    # ========================================================================

    async def _extract_content_id_after_publish(
        self,
        task: PublishTask,
        cookie_json: str,
    ) -> tuple[str | None, str | None]:
        """上传后通过 Playwright 访问"我的主页"抓取最新发布内容的 content_id。

        策略：
            1. 解析 cookie_json 获取 cookies 列表
            2. 通过 ChromiumManager 启动浏览器（复用 cookie）
            3. 访问平台"我的主页"URL（由子类 _get_profile_url 提供）
            4. 等待页面加载，找到最新发布的内容
            5. 提取 content_id 和 URL（由子类 _parse_latest_content_from_profile 实现）
            6. 与 task.title 做相似度校验，确保是刚发布的内容

        容错：
            - 抓取失败返回 (None, None)，不阻断发布成功
            - 重试 3 次，每次间隔 2 秒（等待平台索引内容）
            - 由 calibrate_worker 的 _fetch_real_data_by_title_fallback 兜底

        Args:
            task: 发布任务（含 title 用于校验）
            cookie_json: Cookie JSON 字符串（Playwright storage_state 格式）

        Returns:
            (content_id, content_url) 元组，失败返回 (None, None)
        """
        # 1. 解析 cookie
        try:
            cookies_data = json.loads(cookie_json)
        except json.JSONDecodeError as exc:
            logger.warning(f"[{self.platform}] cookie_json 解析失败: {exc}")
            return None, None

        # 兼容两种格式：纯列表 [cookie, ...] 或 storage_state {"cookies": [...]}
        if isinstance(cookies_data, dict) and "cookies" in cookies_data:
            cookies_list = cookies_data["cookies"]
        elif isinstance(cookies_data, list):
            cookies_list = cookies_data
        else:
            logger.warning(f"[{self.platform}] cookie_json 格式不识别")
            return None, None

        if not cookies_list:
            logger.warning(f"[{self.platform}] cookie 列表为空")
            return None, None

        # 2. 获取"我的主页"URL
        profile_url = self._get_profile_url(task, cookies_list)
        if not profile_url:
            logger.info(
                f"[{self.platform}] 未实现 _get_profile_url，跳过 content_id 抓取"
            )
            return None, None

        # 3. 启动浏览器并抓取（带重试）
        from ..core.chromium import get_chromium_manager

        chromium = await get_chromium_manager()
        # 使用独立 context_id，避免与采集器冲突
        context_id = f"{self.platform}_{task.account}_post_extract"

        try:
            context = await chromium.get_context(context_id, cookies_list)
        except Exception as exc:
            logger.warning(f"[{self.platform}] 启动浏览器失败: {exc}")
            return None, None

        # B2：无论抓取成功与否，publish 结束必须释放 context（LRU 上限依赖及时释放）
        try:
            return await self._scrape_profile_with_retries(
                chromium, context_id, context, profile_url, task
            )
        finally:
            try:
                await chromium.release_context(context_id)
            except Exception as exc:
                logger.warning(f"[{self.platform}] 释放 BrowserContext 失败: {exc}")

    async def _scrape_profile_with_retries(
        self,
        chromium: Any,
        context_id: str,
        context: Any,
        profile_url: str,
        task: PublishTask,
    ) -> tuple[str | None, str | None]:
        """带重试的主页抓取循环（从 _extract_content_id_after_publish 拆出）。"""
        # 4. 重试 3 次，每次间隔 2 秒
        max_attempts = 3
        retry_interval_seconds = 2

        for attempt in range(max_attempts):
            page = await context.new_page()
            try:
                # 5. 访问"我的主页"
                try:
                    await page.goto(
                        profile_url,
                        wait_until="networkidle",
                        timeout=15000,
                    )
                except Exception as exc:
                    logger.warning(
                        f"[{self.platform}] 访问主页失败 attempt={attempt + 1}: {exc}"
                    )
                    # 退化：用 domcontentloaded
                    try:
                        await page.goto(
                            profile_url,
                            wait_until="domcontentloaded",
                            timeout=10000,
                        )
                    except Exception:
                        continue

                # 等待页面动态内容加载（平台通常是 SPA）
                await asyncio.sleep(2)

                # 6. 子类解析最新内容
                try:
                    content_id, content_url = await self._parse_latest_content_from_profile(
                        page, task
                    )
                except Exception as exc:
                    logger.warning(
                        f"[{self.platform}] 解析最新内容失败 attempt={attempt + 1}: {exc}"
                    )
                    content_id, content_url = None, None

                if content_id:
                    # 7. 校验：与 task.title 做相似度比对
                    # 防止抓到旧内容（平台可能未及时索引新内容）
                    is_match = await self._verify_content_matches_task(
                        page, task, content_id, content_url
                    )

                    if is_match:
                        logger.info(
                            f"[{self.platform}] content_id 校验通过: "
                            f"content_id={content_id} title_match=True"
                        )
                        return content_id, content_url
                    else:
                        logger.info(
                            f"[{self.platform}] content_id 校验不通过"
                            f"（可能抓到旧内容），重试 attempt={attempt + 1}"
                        )

                # 等待 2 秒后重试
                if attempt < max_attempts - 1:
                    await asyncio.sleep(retry_interval_seconds)

            finally:
                try:
                    await page.close()
                except Exception:
                    pass

        # 8. 所有重试都失败，返回 None（由 calibrate_worker 兜底）
        logger.warning(
            f"[{self.platform}] P2-1 抓取 content_id 全部重试失败: "
            f"account={task.account} title={task.title[:50]}"
        )
        return None, None

    def _get_profile_url(
        self,
        task: PublishTask,
        cookies_list: list[dict[str, Any]],
    ) -> str | None:
        """子类实现：返回当前账号"我的主页"URL。

        Args:
            task: 发布任务
            cookies_list: Cookie 列表（可从中提取 sec_uid / uid 等）

        Returns:
            "我的主页"完整 URL，或 None 表示不支持
        """
        # 默认实现：不支持（子类覆盖）
        return None

    async def _parse_latest_content_from_profile(
        self,
        page: Any,
        task: PublishTask,
    ) -> tuple[str | None, str | None]:
        """子类实现：从"我的主页"页面解析最新发布内容的 (content_id, content_url)。

        Args:
            page: Playwright Page 对象（已加载"我的主页"）
            task: 发布任务（含 title 用于辅助匹配）

        Returns:
            (content_id, content_url) 元组，失败返回 (None, None)
        """
        # 默认实现：不支持（子类覆盖）
        return None, None

    async def _verify_content_matches_task(
        self,
        page: Any,
        task: PublishTask,
        content_id: str,
        content_url: str | None,
    ) -> bool:
        """校验抓取到的 content_id 对应的内容是否与 task 匹配。

        防止抓到旧内容（平台可能未及时索引新内容）。

        策略：
            - 默认实现：直接返回 True（信任第一条是最新发布）
            - 子类可覆盖：通过访问 content_url 详情页，比对 title

        Args:
            page: Playwright Page 对象
            task: 发布任务
            content_id: 抓取到的内容 ID
            content_url: 抓取到的内容 URL

        Returns:
            True 表示匹配，False 表示不匹配
        """
        # 默认实现：信任第一条是最新发布
        # 子类可覆盖以做更严格的校验
        return True

    # ========================================================================
    # 辅助方法
    # ========================================================================

    async def _invoke_sau_upload(self, uploader: Any) -> None:
        """调用 sau uploader 的统一入口。

        sau 的所有 uploader 类都遵循以下约定：
            - `async def main(self)`：统一入口，内部启动 playwright 并调用 upload(playwright)
            - `async def upload(self, playwright)`：实际上传逻辑，需要 playwright 参数

        优先调用 main()（sau 约定的入口），若不存在则手动启动 playwright 调 upload()。
        """
        # 优先调用 main() —— sau 所有 uploader 都实现了这个入口
        if hasattr(uploader, "main") and callable(getattr(uploader, "main")):
            await uploader.main()
            return

        # 退化路径：手动启动 playwright 调 upload(playwright)
        if hasattr(uploader, "upload") and callable(getattr(uploader, "upload")):
            try:
                from patchright.async_api import async_playwright
            except ImportError:
                from playwright.async_api import async_playwright

            async with async_playwright() as playwright:
                await uploader.upload(playwright)
            return

        raise RuntimeError(
            f"sau uploader {type(uploader).__name__} 没有 main 或 upload 方法，"
            f"无法调用上传逻辑"
        )

    async def _write_cookie_to_file(self, account: str, cookie_json: str) -> Path:
        """把 cookie_json 写入临时文件。

        A2：platform/account 参与文件名拼接，必须先通过安全名校验
        （^[A-Za-z0-9_-]{1,64}$，防路径穿越/注入）；写入前再做一次
        resolve 包含性断言（双保险）。
        """
        validate_safe_name(self.platform, "platform")
        validate_safe_name(account, "account")

        account_file = self._cookies_dir / f"{self.platform}_{account}.json"
        # 双保险：resolve 后断言仍位于 cookies 目录内，逃逸即拒绝
        account_file = ensure_path_within(account_file, self._cookies_dir)
        account_file.write_text(cookie_json, encoding="utf-8")
        return account_file

    async def _update_cookie_from_file(self, account: str, account_file: Path) -> None:
        """从文件读取更新后的 cookie（sau 内部会更新 storage_state）。"""
        try:
            from sqlalchemy import text

            from ..core.crypto import encrypt_cookie_json_for_storage
            from ..core.db import get_session

            if account_file.exists():
                new_cookie_json = account_file.read_text(encoding="utf-8")
                # A3：回写前静态加密（幂等）
                encrypted = encrypt_cookie_json_for_storage(new_cookie_json)
                async with get_session() as session:
                    await session.execute(
                        text("""
                            UPDATE cookies
                            SET cookie_json = :cookie_json, updated_at = :now
                            WHERE platform = :platform AND account_name = :account
                        """),
                        {
                            "cookie_json": encrypted,
                            "now": datetime.utcnow(),
                            "platform": self.platform,
                            "account": account,
                        },
                    )
        except Exception as exc:
            logger.warning(f"[{self.platform}] 更新 cookie 文件失败: {exc}")

    async def _cleanup_old_temp_files(self) -> None:
        """清理 7 天前的临时 cookie 文件。"""
        try:
            import time as _time

            now = _time.time()
            for f in self._cookies_dir.glob("*.json"):
                if f.stat().st_mtime < now - 7 * 86400:
                    f.unlink(missing_ok=True)
        except Exception:
            pass

    # ========================================================================
    # Cookie 解析工具（供子类 _get_profile_url 使用）
    # ========================================================================

    @staticmethod
    def _get_cookie_value(
        cookies_list: list[dict[str, Any]],
        name: str,
    ) -> str | None:
        """从 cookies 列表中获取指定 cookie 的值。

        Args:
            cookies_list: Cookie 列表
            name: Cookie 名称

        Returns:
            Cookie 值，或 None
        """
        for cookie in cookies_list:
            if cookie.get("name") == name:
                return cookie.get("value")
        return None

    @staticmethod
    def _title_similarity(title_a: str, title_b: str) -> float:
        """计算两个标题的相似度（Jaccard 相似度，基于字符级 bigram）。

        用于校验抓取到的内容是否与 task.title 匹配。

        Args:
            title_a: 标题 A
            title_b: 标题 B

        Returns:
            相似度 [0.0, 1.0]
        """
        if not title_a or not title_b:
            return 0.0

        # 字符级 bigram
        def bigrams(s: str) -> set[str]:
            s = s.strip().lower()
            if len(s) < 2:
                return {s}
            return {s[i : i + 2] for i in range(len(s) - 1)}

        bg_a = bigrams(title_a)
        bg_b = bigrams(title_b)

        if not bg_a or not bg_b:
            return 0.0

        intersection = bg_a & bg_b
        union = bg_a | bg_b
        return len(intersection) / len(union) if union else 0.0
