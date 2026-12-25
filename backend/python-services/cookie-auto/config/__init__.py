"""配置系统统一入口模块。

设计意图：
    - 作为 cookie-auto 子系统配置层的统一对外出口
    - 采用「扁平化命名空间」策略：通过 `from .xxx import *` 将所有子模块
      的常量汇聚到本包命名空间，调用方仅需 `from config import PLATFORM`
      即可获取任意配置项，无需关心具体来源文件
    - 与 `core/config.py` 中的 StaticConfig/DynamicConfig 形成「双层配置体系」：
        * core/config.py 负责与主项目 PG configs 表对接的动态配置
        * config/* 负责本子系统运行时的静态常量与平台特定参数
    - 导入顺序：base → db → 各平台配置（base 末尾已导入平台配置，
      此处显式导入 db_config 以保证数据库常量可用）

信息时效: 截至 2026-07-28

合规声明：
    本配置系统参考 MediaCrawler 项目的模块化架构思想重新实现，
    未复制其源码，所有内容均为本项目自研，符合 NON-COMMERCIAL
    LEARNING LICENSE 1.1 合规要求。
"""

from __future__ import annotations

# 基础配置：包含平台选择、登录方式、爬取行为、CDP 浏览器等核心常量
# 末尾会级联导入各平台子配置
from .base_config import *  # noqa: F401, F403

# 数据库配置：PostgreSQL / Redis 连接参数，从环境变量读取
from .db_config import *  # noqa: F401, F403

# 各平台配置由 base_config 末尾的 import * 级联引入，
# 此处显式列出以保证模块显式可见性，便于 IDE 静态分析与重构追溯
from .xhs_config import *  # noqa: F401, F403
from .dy_config import *  # noqa: F401, F403
from .ks_config import *  # noqa: F401, F403
from .bilibili_config import *  # noqa: F401, F403
from .weibo_config import *  # noqa: F401, F403
from .tieba_config import *  # noqa: F401, F403
from .zhihu_config import *  # noqa: F401, F403

__all__: list[str] = [
    # 模块标识元信息
    "__version__",
]

# 配置系统版本号：用于运行时校验配置兼容性
__version__: str = "1.0.0"
