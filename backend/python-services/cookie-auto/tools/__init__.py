"""Cookie 自动化子系统 - 工具模块。

汇总所有工具组件，提供统一导出入口。

包含以下工具：
- async_file_writer: 异步文件写入器
- browser_launcher: 轻量级浏览器启动器（Playwright）
- cdp_browser: CDP 浏览器管理器（复用用户已有 Chrome）
- crawler_util: 爬虫通用工具（UA 池、休眠、下载等）
- easing: 缓动函数集合
- file_header_manager: 文件头（Magic Number）识别
- httpx_util: HTTP 客户端封装
- slider_util: 滑块验证码工具
- time_util: 时间工具
- user_hash: 用户哈希工具
- utils: 通用工具函数
- words: 分词与词云工具
- app_runner: 应用启动器

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

__all__: list[str] = [
    "async_file_writer",
    "browser_launcher",
    "cdp_browser",
    "crawler_util",
    "easing",
    "file_header_manager",
    "httpx_util",
    "slider_util",
    "time_util",
    "user_hash",
    "utils",
    "words",
    "app_runner",
]
