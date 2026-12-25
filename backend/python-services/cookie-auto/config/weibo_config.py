"""微博平台配置模块。

设计意图：
    - 隔离微博特有的运行参数：UA、爬取上限、签名密钥等
    - 微博接口对未登录用户可见数据有限，建议复用登录态
    - 微博采用 xsrf_token + OAuth 签名机制

信息时效: 截至 2026-07-28

合规声明：参考架构、自研实现，未复制源码。
"""

from __future__ import annotations

import os

# 单次任务最大爬取微博数（覆盖 base_config.CRAWLER_MAX_NOTES_COUNT）
WB_MAX_NOTE_COUNT: int = int(os.getenv("WB_MAX_NOTE_COUNT", "20"))

# 单微博最大爬取评论数（覆盖 base_config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES）
WB_CRAWLER_MAX_COMMENTS_COUNT: int = int(os.getenv("WB_CRAWLER_MAX_COMMENTS_COUNT", "20"))

# 浏览器 User-Agent：为空时使用默认 UA
WB_USER_AGENT: str = os.getenv("WB_USER_AGENT", "")

# 登录二维码图片落盘路径
WB_LOGIN_QR_IMAGE_PATH: str = os.getenv("WB_LOGIN_QR_IMAGE_PATH", "")

# 微博 Web API 域名
WB_API_HOST: str = os.getenv("WB_API_HOST", "https://weibo.com")

# 微博创作者中心域名（用于发布视频/文章）
WB_CREATOR_HOST: str = os.getenv("WB_CREATOR_HOST", "https://weibo.com/ajax")

# 微博视频上传接口URL
WB_UPLOAD_URL: str = os.getenv(
    "WB_UPLOAD_URL", "https://fileservice.weibo.com/upload"
)

# 微博发布视频时默认可见性：
# 公开=all | 好友圈=friend | 仅自己可见=private | 群组=group
WB_DEFAULT_VISIBILITY: str = os.getenv("WB_DEFAULT_VISIBILITY", "all")

# 微博上传接口最大文件大小（字节）：默认 2GB
WB_MAX_VIDEO_SIZE: int = int(os.getenv("WB_MAX_VIDEO_SIZE", str(2 * 1024 * 1024 * 1024)))

# 微博上传支持的视频时长（秒）：默认 5 分钟
WB_MAX_VIDEO_DURATION: int = int(os.getenv("WB_MAX_VIDEO_DURATION", "300"))

# 是否同步到微博正文
WB_SYNC_TO_STATUS: bool = os.getenv("WB_SYNC_TO_STATUS", "true").lower() == "true"

# 是否发布到微博故事（24小时后自动删除）
WB_PUBLISH_AS_STORY: bool = os.getenv("WB_PUBLISH_AS_STORY", "false").lower() == "true"
