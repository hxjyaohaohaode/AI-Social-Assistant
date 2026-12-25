"""小红书平台配置模块。

设计意图：
    - 隔离小红书特有的运行参数：UA、签名服务、海外版切换、发布参数等
    - XHS_SIGN_URL 指向本地签名服务，避免在主进程内嵌入逆向代码
    - 海外版（rednote.com）与国内版域名/Cookie 域不同，通过开关切换
    - 二维码登录图片落盘路径可定制，便于运维排查
    - 小红书采用 x-s + x-t 签名机制，需要本地签名服务或浏览器注入

信息时效: 截至 2026-07-28

合规声明：参考架构、自研实现，未复制源码。
"""

from __future__ import annotations

import os

# ============================================================================
# 基础爬取参数
# ============================================================================

# 是否使用海外版小红书（rednote.com）
# 开启后 API 走 webapi.rednote.com，Cookie 域使用 .rednote.com
XHS_INTERNATIONAL: bool = os.getenv("XHS_INTERNATIONAL", "false").lower() == "true"

# 单次任务最大爬取笔记数（覆盖 base_config.CRAWLER_MAX_NOTES_COUNT）
XHS_MAX_NOTE_COUNT: int = int(os.getenv("XHS_MAX_NOTE_COUNT", "20"))

# 单帖最大爬取评论数（覆盖 base_config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES）
XHS_CRAWLER_MAX_COMMENTS_COUNT: int = int(os.getenv("XHS_CRAWLER_MAX_COMMENTS_COUNT", "20"))

# 登录二维码图片落盘路径（为空则不落盘，仅在线展示）
XHS_LOGIN_QR_IMAGE_PATH: str = os.getenv("XHS_LOGIN_QR_IMAGE_PATH", "")

# 浏览器 User-Agent：为空时由浏览器层使用默认 UA
# 建议使用最近版本 Chrome 的真实 UA 以降低风控触发概率
XHS_USER_AGENT: str = os.getenv("XHS_USER_AGENT", "")

# ============================================================================
# 签名服务配置
# ============================================================================

# 签名服务 URL：用于生成 x-s 签名，部署方式参考项目文档
# 示例：http://127.0.0.1:5001/sign
XHS_SIGN_URL: str = os.getenv("XHS_SIGN_URL", "")

# ============================================================================
# 域名与API配置
# ============================================================================

# 小红书国内版 Web API 域名
XHS_API_HOST_CN: str = os.getenv("XHS_API_HOST_CN", "https://edith.xiaohongshu.com")

# 小红书海外版 Web API 域名
XHS_API_HOST_INTL: str = os.getenv("XHS_API_HOST_INTL", "https://webapi.rednote.com")

# 小红书创作者中心域名（用于发布笔记/视频）
XHS_CREATOR_HOST: str = os.getenv("XHS_CREATOR_HOST", "https://creator.xiaohongshu.com")

# 自动选择 API 域名（基于海外版开关）
XHS_API_HOST: str = XHS_API_HOST_INTL if XHS_INTERNATIONAL else XHS_API_HOST_CN

# ============================================================================
# 发布参数配置
# ============================================================================

# 发布笔记时默认可见性：public(公开) | private(私密)
XHS_DEFAULT_VISIBILITY: str = os.getenv("XHS_DEFAULT_VISIBILITY", "public")

# 发布视频时是否同步发布为笔记（而非纯视频）
XHS_PUBLISH_AS_NOTE: bool = os.getenv("XHS_PUBLISH_AS_NOTE", "true").lower() == "true"

# 发布笔记时是否开启评论
XHS_ENABLE_COMMENT: bool = os.getenv("XHS_ENABLE_COMMENT", "true").lower() == "true"

# 发布笔记时是否开启转发
XHS_ENABLE_SHARE: bool = os.getenv("XHS_ENABLE_SHARE", "true").lower() == "true"

# 发布笔记时是否开启下载
XHS_ENABLE_DOWNLOAD: bool = os.getenv("XHS_ENABLE_DOWNLOAD", "false").lower() == "true"

# ============================================================================
# 上传限制配置
# ============================================================================

# 小红书上传图片接口最大文件大小（字节）：默认 32MB
XHS_MAX_IMAGE_SIZE: int = int(os.getenv("XHS_MAX_IMAGE_SIZE", str(32 * 1024 * 1024)))

# 小红书上传视频接口最大文件大小（字节）：默认 1GB
XHS_MAX_VIDEO_SIZE: int = int(os.getenv("XHS_MAX_VIDEO_SIZE", str(1024 * 1024 * 1024)))

# 小红书上传视频支持的视频时长（秒）：默认 5 分钟
XHS_MAX_VIDEO_DURATION: int = int(os.getenv("XHS_MAX_VIDEO_DURATION", "300"))

# 单次最多上传图片数量
XHS_MAX_IMAGE_COUNT: int = int(os.getenv("XHS_MAX_IMAGE_COUNT", "9"))

# ============================================================================
# 风控相关配置
# ============================================================================

# 小红书发布笔记后的最小间隔时间（秒），避免频繁发布触发风控
XHS_PUBLISH_MIN_INTERVAL: int = int(os.getenv("XHS_PUBLISH_MIN_INTERVAL", "60"))

# 小红书发布笔记时是否启用滑块验证自动处理
XHS_ENABLE_SLIDER_AUTO_SOLVE: bool = os.getenv(
    "XHS_ENABLE_SLIDER_AUTO_SOLVE", "true"
).lower() == "true"
