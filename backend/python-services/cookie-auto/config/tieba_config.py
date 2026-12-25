"""百度贴吧平台配置模块。

设计意图：
    - 隔离贴吧特有的运行参数：UA、客户端签名密钥等
    - TIEBA_CLIENT_SECRET 用于客户端接口签名，缺失时降级为 Web 接口
    - 贴吧反爬较为严格，建议保持低并发

信息时效: 截至 2026-07-28

合规声明：参考架构、自研实现，未复制源码。
"""

from __future__ import annotations

import os

# 单次任务最大爬取帖子数（覆盖 base_config.CRAWLER_MAX_NOTES_COUNT）
TIEBA_MAX_NOTE_COUNT: int = int(os.getenv("TIEBA_MAX_NOTE_COUNT", "20"))

# 单帖最大爬取评论数（覆盖 base_config.CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES）
TIEBA_CRAWLER_MAX_COMMENTS_COUNT: int = int(os.getenv("TIEBA_CRAWLER_MAX_COMMENTS_COUNT", "20"))

# 浏览器 User-Agent：为空时使用默认 UA
TIEBA_USER_AGENT: str = os.getenv("TIEBA_USER_AGENT", "")

# 客户端接口签名密钥：用于调用贴吧 App 接口时的请求签名
# 为空时自动降级为 Web 接口（数据维度可能略有差异）
TIEBA_CLIENT_SECRET: str = os.getenv("TIEBA_CLIENT_SECRET", "")