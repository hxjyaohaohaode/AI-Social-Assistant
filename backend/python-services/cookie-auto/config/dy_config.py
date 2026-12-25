"""抖音平台配置模块。

设计意图：
    - 隔离抖音特有的运行参数：UA、二维码图片路径、签名URL等
    - 抖音风控较严，建议保持较低的并发与评论爬取数
    - 二维码图片落盘路径可定制，便于排查登录失败问题
    - 抖音Web接口需要 a-bogus 签名，可通过本地签名服务或浏览器注入实现

信息时效: 截至 2026-07-28

合规声明：参考架构、自研实现，未复制源码。
"""

from __future__ import annotations

import os

# 单次任务最大爬取视频数（覆盖 base_config.CRAWLER_MAX_NOTES_COUNT）
DY_MAX_NOTE_COUNT: int = int(os.getenv("DY_MAX_NOTE_COUNT", "20"))

# 单视频最大爬取评论数（覆盖 base_config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES）
DY_CRAWLER_MAX_COMMENTS_COUNT: int = int(os.getenv("DY_CRAWLER_MAX_COMMENTS_COUNT", "20"))

# 浏览器 User-Agent：为空时使用默认 UA
# 抖音对 UA 一致性敏感，建议与登录时使用的 UA 保持一致
DY_USER_AGENT: str = os.getenv("DY_USER_AGENT", "")

# 登录二维码图片落盘路径
DY_LOGIN_QR_IMAGE_PATH: str = os.getenv("DY_LOGIN_QR_IMAGE_PATH", "")

# 签名服务 URL：用于生成 a-bogus / X-Bogus 签名
# 部署方式：本地 Node.js 服务或浏览器内 JS 注入
# 示例：http://127.0.0.1:5002/sign
DY_SIGN_URL: str = os.getenv("DY_SIGN_URL", "")

# 是否启用 msToken 自动获取：msToken 是抖音反爬关键参数
# True: 通过浏览器自动获取 msToken
# False: 需要手动提供或通过签名服务生成
DY_ENABLE_MSTOKEN: bool = os.getenv("DY_ENABLE_MSTOKEN", "true").lower() == "true"

# 抖音Web API 域名
DY_API_HOST: str = os.getenv("DY_API_HOST", "https://www.douyin.com")

# 抖音创作者中心域名（用于发布视频）
DY_CREATOR_HOST: str = os.getenv("DY_CREATOR_HOST", "https://creator.douyin.com")

# 发布视频时的默认可见性：public(公开) | private(私密) | friends(好友可见)
DY_DEFAULT_VISIBILITY: str = os.getenv("DY_DEFAULT_VISIBILITY", "public")

# 发布视频时是否同步到西瓜视频
DY_SYNC_TO_XIGUA: bool = os.getenv("DY_SYNC_TO_XIGUA", "false").lower() == "true"

# 发布视频时是否同步到抖音火山版
DY_SYNC_TO_HUOSHAN: bool = os.getenv("DY_SYNC_TO_HUOSHAN", "false").lower() == "true"

# 抖音上传接口最大文件大小（字节）：默认 4GB
DY_MAX_VIDEO_SIZE: int = int(os.getenv("DY_MAX_VIDEO_SIZE", str(4 * 1024 * 1024 * 1024)))

# 抖音上传支持的视频时长（秒）：默认 15 分钟
DY_MAX_VIDEO_DURATION: int = int(os.getenv("DY_MAX_VIDEO_DURATION", "900"))
