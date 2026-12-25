"""基础配置模块：定义 cookie-auto 子系统运行时的核心常量。

设计意图：
    - 集中管理跨平台共享的运行参数（平台选择、登录方式、爬取行为、
      CDP 浏览器控制、IP 代理、数据落盘等）
    - 所有常量使用大写命名 + 中文行内注释，便于运维快速定位
    - 敏感字段（如代理 URL、自定义浏览器路径）允许从环境变量覆写，
      默认值为空字符串以避免硬编码凭据
    - 末尾通过 `from .xxx_config import *` 级联引入各平台子配置，
      使 `from config.base_config import *` 即可获得全量配置项
    - 与 core/config.py 的 StaticConfig 解耦：本模块只承载常量，
      不涉及动态刷新逻辑

信息时效: 截至 2026-07-28

合规声明：
    参考开源项目模块化架构思想重新实现，未复制源码，自研合规。
"""

from __future__ import annotations

import os
from typing import Any, Dict

# ============================================================================
# 平台与爬取入口配置
# ============================================================================

# 目标平台标识，可选值：xhs(小红书) | dy(抖音) | ks(快手) | bili(B站) | wb(微博) | tieba(贴吧) | zhihu(知乎)
# 该值决定 crawler 注册表分发到哪个平台适配器
PLATFORM: str = os.getenv("COOKIE_AUTO_PLATFORM", "xhs")

# 关键词搜索字符串，多关键词以英文逗号分隔（如 "编程副业,编程兼职"）
# 仅在 CRAWLER_TYPE="search" 时生效
KEYWORDS: str = os.getenv("COOKIE_AUTO_KEYWORDS", "")

# 登录方式：qrcode(扫码) | phone(手机号) | cookie(直接注入 Cookie)
# 扫码登录适合首次接入，Cookie 登录适合复用已有会话
LOGIN_TYPE: str = os.getenv("COOKIE_AUTO_LOGIN_TYPE", "qrcode")

# 爬取类型：search(关键词搜索) | detail(指定帖子详情) | creator(创作者主页)
# 不同类型对应不同的入口 URL 构造策略
CRAWLER_TYPE: str = os.getenv("COOKIE_AUTO_CRAWLER_TYPE", "search")

# ============================================================================
# IP 代理配置
# ============================================================================

# 是否启用 IP 代理池（高并发爬取时建议启用，单机调试可关闭）
ENABLE_IP_PROXY: bool = os.getenv("COOKIE_AUTO_ENABLE_IP_PROXY", "false").lower() == "true"

# 代理池规模：控制预热的代理 IP 数量，越大并发能力越强但成本越高
IP_PROXY_POOL_COUNT: int = int(os.getenv("COOKIE_AUTO_IP_PROXY_POOL_COUNT", "2"))

# 代理 Provider 名称：kuaidaili(快代理) | wandouhttp(豌豆) | static(静态代理)
IP_PROXY_PROVIDER_NAME: str = os.getenv("COOKIE_AUTO_IP_PROXY_PROVIDER", "kuaidaili")

# 静态代理 URL，仅在 IP_PROXY_PROVIDER_NAME="static" 时使用
# 格式：http://user:password@host:port 或 http://host:port
STATIC_PROXY_URL: str = os.getenv("COOKIE_AUTO_STATIC_PROXY_URL", "")

# ============================================================================
# 浏览器运行模式配置
# ============================================================================

# 是否启用无头模式：True 不显示浏览器窗口（适合生产），False 显示窗口（适合调试）
# 注意：部分平台风控在无头模式下更严格，必要时请关闭以人工通过验证
HEADLESS: bool = os.getenv("COOKIE_AUTO_HEADLESS", "false").lower() == "true"

# 是否保存登录态到本地 user_data_dir：复用登录态可避免每次扫码
SAVE_LOGIN_STATE: bool = os.getenv("COOKIE_AUTO_SAVE_LOGIN_STATE", "true").lower() == "true"

# ============================================================================
# CDP (Chrome DevTools Protocol) 配置
# 通过 CDP 连接用户真实浏览器，反检测能力优于 playwright 内置 chromium
# ============================================================================

# 是否启用 CDP 模式（连接用户本机 Chrome/Edge 进行控制）
ENABLE_CDP_MODE: bool = os.getenv("COOKIE_AUTO_ENABLE_CDP_MODE", "true").lower() == "true"

# CDP 远程调试端口，被占用时会自动探测下一个可用端口
CDP_DEBUG_PORT: int = int(os.getenv("COOKIE_AUTO_CDP_DEBUG_PORT", "9222"))

# CDP 模式下是否启用无头：无头时部分反检测特征可能暴露
CDP_HEADLESS: bool = os.getenv("COOKIE_AUTO_CDP_HEADLESS", "false").lower() == "true"

# 是否连接用户已开启的浏览器（需用户先用 --remote-debugging-port 启动 Chrome）
# 反检测效果最佳，因为复用了用户的全部 Cookie/扩展/历史
CDP_CONNECT_EXISTING: bool = os.getenv("COOKIE_AUTO_CDP_CONNECT_EXISTING", "true").lower() == "true"

# 浏览器启动超时（秒）：超过此时间未启动成功则抛出异常
BROWSER_LAUNCH_TIMEOUT: int = int(os.getenv("COOKIE_AUTO_BROWSER_LAUNCH_TIMEOUT", "60"))

# 程序结束时是否自动关闭浏览器：调试时设 False 可保留浏览器供排查
AUTO_CLOSE_BROWSER: bool = os.getenv("COOKIE_AUTO_AUTO_CLOSE_BROWSER", "true").lower() == "true"

# 自定义浏览器可执行文件路径（为空则自动探测 Chrome/Edge 安装路径）
# Windows: C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe
# macOS:   /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
CUSTOM_BROWSER_PATH: str = os.getenv("COOKIE_AUTO_CUSTOM_BROWSER_PATH", "")

# ============================================================================
# 数据落盘配置
# ============================================================================

# 数据保存方式：csv | db | json | jsonl | sqlite | excel | postgres
# postgres 与主项目共享 PG 实例，具备去重能力，推荐生产使用
SAVE_DATA_OPTION: str = os.getenv("COOKIE_AUTO_SAVE_DATA_OPTION", "postgres")

# 数据保存路径：为空时落盘到默认 data 目录
SAVE_DATA_PATH: str = os.getenv("COOKIE_AUTO_SAVE_DATA_PATH", "")

# 浏览器用户数据目录模板：%s 会被替换为平台名（如 xhs_user_data_dir）
USER_DATA_DIR: str = "%s_user_data_dir"

# ============================================================================
# 爬取行为控制
# ============================================================================

# 起始页码：从第几页开始爬取（分页场景下使用）
START_PAGE: int = int(os.getenv("COOKIE_AUTO_START_PAGE", "1"))

# 单次任务最大爬取帖子/视频数（控制任务时长与目标站点压力）
CRAWLER_MAX_NOTES_COUNT: int = int(os.getenv("COOKIE_AUTO_MAX_NOTES_COUNT", "20"))

# 平台级并发数：建议保持在 1，避免触发风控
MAX_CONCURRENCY_NUM: int = int(os.getenv("COOKIE_AUTO_MAX_CONCURRENCY_NUM", "1"))

# 是否爬取媒体资源（图片/视频原文件）：默认关闭以节省带宽
ENABLE_GET_MEIDAS: bool = os.getenv("COOKIE_AUTO_ENABLE_GET_MEDIAS", "false").lower() == "true"

# 是否爬取一级评论
ENABLE_GET_COMMENTS: bool = os.getenv("COOKIE_AUTO_ENABLE_GET_COMMENTS", "true").lower() == "true"

# 单帖最大爬取评论数（一级评论）
CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES: int = int(
    os.getenv("COOKIE_AUTO_MAX_COMMENTS_SINGLENOTES", "20")
)

# 是否爬取二级评论（回复评论）：开启会显著增加请求量
ENABLE_GET_SUB_COMMENTS: bool = os.getenv("COOKIE_AUTO_ENABLE_SUB_COMMENTS", "false").lower() == "true"

# ============================================================================
# 词云与文本处理配置
# ============================================================================

# 是否生成评论词云图
ENABLE_GET_WORDCLOUD: bool = os.getenv("COOKIE_AUTO_ENABLE_WORDCLOUD", "false").lower() == "true"

# 自定义词云分词词典：key=自定义词，value=所属分组
# 用于纠正默认分词器的错误切分
CUSTOM_WORDS: Dict[str, str] = {
    "零几": "年份",
    "高频词": "专业术语",
}

# 停用词文件路径（中文分词时过滤无意义词）
STOP_WORDS_FILE: str = os.getenv("COOKIE_AUTO_STOP_WORDS_FILE", "")

# 中文字体文件路径（词云渲染用）
FONT_PATH: str = os.getenv("COOKIE_AUTO_FONT_PATH", "")

# ============================================================================
# 节流与安全配置
# ============================================================================

# 爬取间隔（秒）：单次请求之间的最大随机休眠时长，抑制风控触发
CRAWLER_MAX_SLEEP_SEC: int = int(os.getenv("COOKIE_AUTO_CRAWLER_MAX_SLEEP_SEC", "2"))

# 是否禁用 SSL 证书验证：仅在中间人代理（mitmproxy/Burp）调试时启用
# 警告：生产环境必须保持 False，否则存在 MITM 风险
DISABLE_SSL_VERIFY: bool = os.getenv("COOKIE_AUTO_DISABLE_SSL_VERIFY", "false").lower() == "true"

# ============================================================================
# 缓存系统配置
# ============================================================================
# FIX-2026-07-28: 补齐缓存配置项，与主项目 .env 和前端面板对齐

# 缓存类型：memory(本地内存) | redis(Redis 分布式缓存)
# 生产环境建议使用 redis，开发环境可使用 memory
CACHE_TYPE: str = os.getenv("COOKIE_AUTO_CACHE_TYPE", "memory")

# 缓存默认过期时间（秒，默认 3600 = 1 小时）
CACHE_DEFAULT_TTL: int = int(os.getenv("COOKIE_AUTO_CACHE_DEFAULT_TTL", "3600"))

# 是否启用请求去重缓存（避免短时间内重复请求同一 URL）
ENABLE_REQUEST_CACHE: bool = os.getenv("COOKIE_AUTO_ENABLE_REQUEST_CACHE", "true").lower() == "true"

# 请求缓存过期时间（秒，默认 300 = 5 分钟）
REQUEST_CACHE_TTL: int = int(os.getenv("COOKIE_AUTO_REQUEST_CACHE_TTL", "300"))

# ============================================================================
# 代理 IP 池 Provider 密钥配置
# ============================================================================
# FIX-2026-07-28: 补齐代理 Provider 密钥配置项，与主项目 .env 和前端面板对齐
# 注意：各 Provider 实现类（kuaidaili_proxy.py 等）会自行读取这些环境变量，
#       这里集中声明是为了配置文档完整性和前端面板展示一致性

# 快代理 API 密钥（需在快代理官网购买后获取）
KUAIDAILI_API_KEY: str = os.getenv("COOKIE_AUTO_KUAILIDAILI_API_KEY", "")

# 快代理订单号（快代理 OpenAPI 需要）
KUAIDAILI_ORDER_ID: str = os.getenv("COOKIE_AUTO_KUAILIDAILI_ORDER_ID", "")

# 豌豆 HTTP API 密钥（对应 .env 中的 COOKIE_AUTO_WANDOU_HTTP_API_KEY）
WANDOU_HTTP_API_KEY: str = os.getenv("COOKIE_AUTO_WANDOU_HTTP_API_KEY", "")

# 极速 HTTP API 密钥（额外 Provider，.env 中可选配置）
JISHU_HTTP_API_KEY: str = os.getenv("COOKIE_AUTO_JISHU_HTTP_API_KEY", "")

# 夕拉代理 API 密钥（额外 Provider，.env 中可选配置）
XILA_API_KEY: str = os.getenv("COOKIE_AUTO_XILA_API_KEY", "")

# 占位类型导出，供静态分析工具识别本模块为 re-export 友好模块
_DUMMY: Any = None

# ============================================================================
# 级联导入各平台配置
# 顺序无强制要求，但保持与 __init__.py 一致以便排查冲突
# ============================================================================
from .bilibili_config import *  # noqa: F401, F403, E402
from .dy_config import *  # noqa: F401, F403, E402
from .ks_config import *  # noqa: F401, F403, E402
from .tieba_config import *  # noqa: F401, F403, E402
from .weibo_config import *  # noqa: F401, F403, E402
from .xhs_config import *  # noqa: F401, F403, E402
from .zhihu_config import *  # noqa: F401, F403, E402
