"""快手平台配置模块。

设计意图：
    - 隔离快手特有的运行参数：UA、爬取上限、签名URL等
    - 快手接口相对宽松，可适当调高并发与评论数
    - 快手GraphQL接口需要 webhook_signature 签名

信息时效: 截至 2026-07-28

合规声明：参考架构、自研实现，未复制源码。
"""

from __future__ import annotations

import os

# 单次任务最大爬取视频数（覆盖 base_config.CRAWLER_MAX_NOTES_COUNT）
KS_MAX_NOTE_COUNT: int = int(os.getenv("KS_MAX_NOTE_COUNT", "20"))

# 单视频最大爬取评论数（覆盖 base_config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES）
KS_CRAWLER_MAX_COMMENTS_COUNT: int = int(os.getenv("KS_CRAWLER_MAX_COMMENTS_COUNT", "20"))

# 浏览器 User-Agent：为空时使用默认 UA
KS_USER_AGENT: str = os.getenv("KS_USER_AGENT", "")

# 登录二维码图片落盘路径
KS_LOGIN_QR_IMAGE_PATH: str = os.getenv("KS_LOGIN_QR_IMAGE_PATH", "")

# 签名服务 URL：用于生成快手GraphQL接口签名
# 示例：http://127.0.0.1:5003/sign
KS_SIGN_URL: str = os.getenv("KS_SIGN_URL", "")

# 快手Web API 域名
KS_API_HOST: str = os.getenv("KS_API_HOST", "https://www.kuaishou.com")

# 快手创作者中心域名（用于发布视频）
KS_CREATOR_HOST: str = os.getenv("KS_CREATOR_HOST", "https://cp.kuaishou.com")

# 发布视频时的默认可见性：public(公开) | private(私密) | friends(好友可见)
KS_DEFAULT_VISIBILITY: str = os.getenv("KS_DEFAULT_VISIBILITY", "public")

# 快手上传接口最大文件大小（字节）：默认 4GB
KS_MAX_VIDEO_SIZE: int = int(os.getenv("KS_MAX_VIDEO_SIZE", str(4 * 1024 * 1024 * 1024)))

# 快手上传支持的视频时长（秒）：默认 10 分钟
KS_MAX_VIDEO_DURATION: int = int(os.getenv("KS_MAX_VIDEO_DURATION", "600"))

# 是否启用快手极速版兼容模式
KS_ENABLE_LITE_MODE: bool = os.getenv("KS_ENABLE_LITE_MODE", "false").lower() == "true"
