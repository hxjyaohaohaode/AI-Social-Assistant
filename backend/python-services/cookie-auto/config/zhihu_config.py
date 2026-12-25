"""知乎平台配置模块。

设计意图：
    - 隔离知乎特有的运行参数：UA、爬取上限、签名密钥等
    - 知乎接口对未登录用户限制较严，建议复用登录态
    - 知乎采用 d_c0 + z_c0 Cookie 鉴权 + X-Zse-93 签名机制

信息时效: 截至 2026-07-28

合规声明：参考架构、自研实现，未复制源码。
"""

from __future__ import annotations

import os

# 单次任务最大爬取回答/文章数（覆盖 base_config.CRAWLER_MAX_NOTES_COUNT）
ZHIHU_MAX_NOTE_COUNT: int = int(os.getenv("ZHIHU_MAX_NOTE_COUNT", "20"))

# 单内容最大爬取评论数（覆盖 base_config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES）
ZHIHU_CRAWLER_MAX_COMMENTS_COUNT: int = int(os.getenv("ZHIHU_CRAWLER_MAX_COMMENTS_COUNT", "20"))

# 浏览器 User-Agent：为空时使用默认 UA
ZHIHU_USER_AGENT: str = os.getenv("ZHIHU_USER_AGENT", "")

# 登录二维码图片落盘路径
ZHIHU_LOGIN_QR_IMAGE_PATH: str = os.getenv("ZHIHU_LOGIN_QR_IMAGE_PATH", "")

# 知乎 Web API 域名
ZHIHU_API_HOST: str = os.getenv("ZHIHU_API_HOST", "https://www.zhihu.com")

# 知乎创作者中心域名（用于发布文章）
ZHIHU_CREATOR_HOST: str = os.getenv("ZHIHU_CREATOR_HOST", "https://zhuanlan.zhihu.com")

# 知乎签名服务 URL：用于生成 X-Zse-96 签名
# 部署方式：本地 Node.js 服务或浏览器内 JS 注入
# 示例：http://127.0.0.1:5004/sign
ZHIHU_SIGN_URL: str = os.getenv("ZHIHU_SIGN_URL", "")

# 知乎 X-Zse-93 标识（版本号，知乎前端构建时生成）
ZHIHU_ZSE_93: str = os.getenv("ZHIHU_ZSE_93", "101_3_3.0")

# 知乎发布文章时默认可见性：
# public(公开) | private(私密) | friends(好友可见)
ZHIHU_DEFAULT_VISIBILITY: str = os.getenv("ZHIHU_DEFAULT_VISIBILITY", "public")

# 知乎发布文章时是否开启赞赏功能
ZHIHU_ENABLE_REWARD: bool = os.getenv("ZHIHU_ENABLE_REWARD", "false").lower() == "true"

# 知乎发布文章时是否开启评论
ZHIHU_ENABLE_COMMENT: bool = os.getenv("ZHIHU_ENABLE_COMMENT", "true").lower() == "true"

# 知乎上传图片接口最大文件大小（字节）：默认 20MB
ZHIHU_MAX_IMAGE_SIZE: int = int(os.getenv("ZHIHU_MAX_IMAGE_SIZE", str(20 * 1024 * 1024)))

# 知乎发布文章时默认专栏ID（为空则发布到个人主页）
ZHIHU_DEFAULT_COLUMN_ID: str = os.getenv("ZHIHU_DEFAULT_COLUMN_ID", "")
