"""上传器注册表。

设计要点：
- 统一管理所有平台上传器实例
- 提供按平台名获取上传器的接口
- 懒加载：首次访问时实例化
"""

from __future__ import annotations

from typing import Dict, Type

from ..core.logger import logger
from .base_uploader import BaseUploader


class UploaderRegistry:
    """上传器注册表。"""

    def __init__(self) -> None:
        self._uploaders: Dict[str, BaseUploader] = {}
        self._uploader_classes: Dict[str, Type[BaseUploader]] = {}

    def register(self, platform: str, uploader_cls: Type[BaseUploader]) -> None:
        """注册上传器类。"""
        self._uploader_classes[platform] = uploader_cls
        logger.info(f"已注册上传器: {platform} -> {uploader_cls.__name__}")

    def get_uploader(self, platform: str) -> BaseUploader | None:
        """获取上传器实例（懒加载）。"""
        if platform in self._uploaders:
            return self._uploaders[platform]

        if platform not in self._uploader_classes:
            logger.warning(f"未注册的平台: {platform}")
            return None

        try:
            uploader = self._uploader_classes[platform]()
            self._uploaders[platform] = uploader
            return uploader
        except Exception as exc:
            logger.error(f"实例化上传器失败 platform={platform}: {exc}", exc_info=True)
            return None

    def list_supported_platforms(self) -> list[str]:
        """列出所有支持的平台。"""
        return list(self._uploader_classes.keys())


# ============================================================================
# 全局单例 + 自动注册
# ============================================================================

_registry: UploaderRegistry | None = None


def get_uploader_registry() -> UploaderRegistry:
    """获取上传器注册表单例。"""
    global _registry
    if _registry is None:
        _registry = UploaderRegistry()
        _auto_register_all(_registry)
    return _registry


def _auto_register_all(registry: UploaderRegistry) -> None:
    """自动注册所有内置上传器。"""
    try:
        from .baijiahao_uploader import BaijiahaoUploader
        registry.register("baijiahao", BaijiahaoUploader)
    except Exception as exc:
        logger.warning(f"注册百家号上传器失败: {exc}")

    try:
        from .bilibili_uploader import BilibiliUploader
        registry.register("bilibili", BilibiliUploader)
    except Exception as exc:
        logger.warning(f"注册B站上传器失败: {exc}")

    try:
        from .douyin_uploader import DouyinUploader
        registry.register("douyin", DouyinUploader)
    except Exception as exc:
        logger.warning(f"注册抖音上传器失败: {exc}")

    try:
        from .kuaishou_uploader import KuaishouUploader
        registry.register("kuaishou", KuaishouUploader)
    except Exception as exc:
        logger.warning(f"注册快手上传器失败: {exc}")

    try:
        from .tencent_uploader import TencentUploader
        registry.register("tencent", TencentUploader)
        registry.register("weixin", TencentUploader)  # 视频号别名
    except Exception as exc:
        logger.warning(f"注册视频号上传器失败: {exc}")

    try:
        from .xhs_uploader import XhsUploader
        registry.register("xhs", XhsUploader)
        registry.register("xiaohongshu", XhsUploader)  # 小红书别名
    except Exception as exc:
        logger.warning(f"注册小红书上传器失败: {exc}")

    # FIX-8-1: TikTok 上传器（社交平台视频上传 SKILL 能力补齐）
    try:
        from .tiktok_uploader import TiktokUploader
        registry.register("tiktok", TiktokUploader)
        registry.register("tk", TiktokUploader)  # TikTok 别名
    except Exception as exc:
        logger.warning(f"注册 TikTok 上传器失败: {exc}")

    # FIX-8-2: YouTube 上传器（社交平台视频上传 SKILL 能力补齐）
    try:
        from .youtube_uploader import YoutubeUploader
        registry.register("youtube", YoutubeUploader)
        registry.register("yt", YoutubeUploader)  # YouTube 别名
    except Exception as exc:
        logger.warning(f"注册 YouTube 上传器失败: {exc}")
