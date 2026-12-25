"""哔哩哔哩平台配置模块。

设计意图：
    - 隔离 B 站特有的运行参数：UA、爬取上限、签名密钥等
    - B 站接口对未登录用户限制较严，建议复用登录态
    - B 站采用 WBI 签名机制，需要 mixin_key 对参数进行签名

信息时效: 截至 2026-07-28

合规声明：参考架构、自研实现，未复制源码。
"""

from __future__ import annotations

import os

# 单次任务最大爬取视频/动态数（覆盖 base_config.CRAWLER_MAX_NOTES_COUNT）
BILI_MAX_NOTE_COUNT: int = int(os.getenv("BILI_MAX_NOTE_COUNT", "20"))

# 单视频最大爬取评论数（覆盖 base_config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES）
BILI_CRAWLER_MAX_COMMENTS_COUNT: int = int(os.getenv("BILI_CRAWLER_MAX_COMMENTS_COUNT", "20"))

# 浏览器 User-Agent：为空时使用默认 UA
BILI_USER_AGENT: str = os.getenv("BILI_USER_AGENT", "")

# 登录二维码图片落盘路径
BILI_LOGIN_QR_IMAGE_PATH: str = os.getenv("BILI_LOGIN_QR_IMAGE_PATH", "")

# B站 Web API 域名
BILI_API_HOST: str = os.getenv("BILI_API_HOST", "https://api.bilibili.com")

# B站创作者中心域名（用于发布视频）
BILI_CREATOR_HOST: str = os.getenv("BILI_CREATOR_HOST", "https://member.bilibili.com")

# B站 WBI 签名密钥获取URL
BILI_WBI_KEY_URL: str = os.getenv(
    "BILI_WBI_KEY_URL", "https://api.bilibili.com/x/web-interface/nav"
)

# B站视频上传接口URL
BILI_UPLOAD_URL: str = os.getenv(
    "BILI_UPLOAD_URL", "https://member.bilibili.com/pre-upload"
)

# B站发布视频时默认分区
# 常用分区：1=动画 5=娱乐 36=科技 119=鬼畜 160=生活
BILI_DEFAULT_TID: int = int(os.getenv("BILI_DEFAULT_TID", "160"))

# B站发布视频时默认版权类型：1=自制 2=转载
BILI_DEFAULT_COPYRIGHT: int = int(os.getenv("BILI_DEFAULT_COPYRIGHT", "1"))

# B站上传接口最大文件大小（字节）：默认 8GB（B站支持较大文件）
BILI_MAX_VIDEO_SIZE: int = int(os.getenv("BILI_MAX_VIDEO_SIZE", str(8 * 1024 * 1024 * 1024)))

# B站上传支持的视频时长（秒）：默认 120 分钟
BILI_MAX_VIDEO_DURATION: int = int(os.getenv("BILI_MAX_VIDEO_DURATION", "7200"))

# 是否启用 B站创作激励计划
BILI_ENABLE_REVENUE: bool = os.getenv("BILI_ENABLE_REVENUE", "true").lower() == "true"
