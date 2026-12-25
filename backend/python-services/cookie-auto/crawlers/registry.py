"""采集器注册表。

设计要点：
- 统一管理所有平台采集器实例
- 提供按平台名获取采集器的接口
- 懒加载：首次访问时实例化
- 与 UploaderRegistry 保持一致的设计模式
"""

from __future__ import annotations

from typing import Dict, Type

from ..core.logger import logger
from .base_crawler import BaseCrawler


class CrawlerRegistry:
    """采集器注册表。"""

    def __init__(self) -> None:
        self._crawlers: Dict[str, BaseCrawler] = {}
        self._crawler_classes: Dict[str, Type[BaseCrawler]] = {}

    def register(self, platform: str, crawler_cls: Type[BaseCrawler]) -> None:
        """注册采集器类。"""
        self._crawler_classes[platform] = crawler_cls
        logger.info(f"已注册采集器: {platform} -> {crawler_cls.__name__}")

    def get_crawler(self, platform: str) -> BaseCrawler | None:
        """获取采集器实例（懒加载）。"""
        if platform in self._crawlers:
            return self._crawlers[platform]

        if platform not in self._crawler_classes:
            logger.warning(f"未注册的平台: {platform}")
            return None

        try:
            crawler = self._crawler_classes[platform]()
            self._crawlers[platform] = crawler
            return crawler
        except Exception as exc:
            logger.error(
                f"实例化采集器失败 platform={platform}: {exc}",
                exc_info=True,
            )
            return None

    def list_supported_platforms(self) -> list[str]:
        """列出所有支持的平台。"""
        return list(self._crawler_classes.keys())


# ============================================================================
# 全局单例 + 自动注册
# ============================================================================

_registry: CrawlerRegistry | None = None


def get_crawler_registry() -> CrawlerRegistry:
    """获取采集器注册表单例。"""
    global _registry
    if _registry is None:
        _registry = CrawlerRegistry()
        _auto_register_all(_registry)
    return _registry


def _auto_register_all(registry: CrawlerRegistry) -> None:
    """自动注册所有内置采集器。

    注册顺序与 MediaCrawler 平台覆盖一致：
        抖音 / 小红书 / 快手 / B站 / 微博 / 知乎 / 百度贴吧

    每个采集器均基于 MediaCrawler 架构思想重写，不复制其源码，
    避免NON-COMMERCIAL LEARNING LICENSE 1.1的合规风险。
    """
    platform_imports: list[tuple[str, str, str]] = [
        ("douyin", "douyin_crawler", "DouyinCrawler"),
        ("xhs", "xhs_crawler", "XhsCrawler"),
        ("xiaohongshu", "xhs_crawler", "XhsCrawler"),  # 别名
        ("kuaishou", "kuaishou_crawler", "KuaishouCrawler"),
        ("bilibili", "bilibili_crawler", "BilibiliCrawler"),
        ("weibo", "weibo_crawler", "WeiboCrawler"),
        ("zhihu", "zhihu_crawler", "ZhihuCrawler"),
        ("tieba", "tieba_crawler", "TiebaCrawler"),  # 百度贴吧
    ]

    for platform, module_name, class_name in platform_imports:
        try:
            import importlib

            module = importlib.import_module(f".{module_name}", package=__package__)
            crawler_cls = getattr(module, class_name)
            registry.register(platform, crawler_cls)
        except Exception as exc:
            logger.warning(f"注册 {platform} 采集器失败: {exc}")
