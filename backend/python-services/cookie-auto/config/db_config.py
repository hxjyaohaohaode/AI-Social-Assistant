"""数据库配置模块：定义 PostgreSQL 与 Redis 的连接参数。

设计意图：
    - 提供「URL 形式」与「拆分字段形式」两套等价配置，调用方按需取用：
        * DATABASE_URL / REDIS_URL：供 SQLAlchemy / redis-py 等库直接传入
        * PG_HOST / PG_PORT / ... ：供需要单独读取字段的组件使用
    - 兼容 `core/config.py` 中的 `StaticConfig`：优先读取 core 已加载
      的 database_url/redis_url，避免环境变量重复声明导致的配置漂移
    - 敏感字段（密码）从环境变量读取，默认值仅用于本地开发，禁止
      直接将生产凭据写入源码

信息时效: 截至 2026-07-28

合规声明：
    参考开源项目模块化架构思想重新实现，未复制源码，自研合规。
"""

from __future__ import annotations

import os
from typing import Any

# ============================================================================
# 兼容性导入：复用 core.config.STATIC_CONFIG 中已加载的数据库连接信息
# 设计动机：core/config.py 已实现环境变量解析与默认值管理，
# 此处复用可避免在两处读取同一环境变量造成行为不一致
# ============================================================================
try:
    from core.config import STATIC_CONFIG  # type: ignore
    _STATIC_DATABASE_URL: str = getattr(STATIC_CONFIG, "database_url", "")
    _STATIC_REDIS_URL: str = getattr(STATIC_CONFIG, "redis_url", "")
except Exception:  # noqa: BLE001
    # 当 core.config 不可用（如单元测试隔离场景）时降级为环境变量
    _STATIC_DATABASE_URL = ""
    _STATIC_REDIS_URL = ""

# ============================================================================
# PostgreSQL 配置
# ============================================================================

# 完整数据库 URL：优先级 STATIC_CONFIG > DATABASE_URL 环境变量 > 默认值
# 格式：postgresql://user:password@host:port/dbname
DATABASE_URL: str = (
    _STATIC_DATABASE_URL
    or os.getenv("DATABASE_URL", "postgresql://postgres@localhost:5432/media_crawler")
)

# 拆分字段形式：供需要单独读取的组件使用（如连接池配置）
PG_HOST: str = os.getenv("PG_HOST", "localhost")
PG_PORT: int = int(os.getenv("PG_PORT", "5432"))
PG_USER: str = os.getenv("PG_USER", "postgres")
# C10：默认密码改为空串（不再内置弱口令兜底），连接构造时检测空值即抛明确错误
PG_PWD: str = os.getenv("PG_PWD", "")
PG_DB: str = os.getenv("PG_DB", "media_crawler")

# PostgreSQL 连接参数聚合字典：供 SQLAlchemy create_engine 一次性传入
postgres_db_config: dict[str, Any] = {
    "user": PG_USER,
    "password": PG_PWD,
    "host": PG_HOST,
    "port": PG_PORT,
    "db_name": PG_DB,
}

# ============================================================================
# Redis 配置
# ============================================================================

# 完整 Redis URL：优先级 STATIC_CONFIG > REDIS_URL 环境变量 > 默认值
# 格式：redis://[:password@]host:port/db_num
REDIS_URL: str = (
    _STATIC_REDIS_URL
    or os.getenv("REDIS_URL", "redis://127.0.0.1:6379/0")
)

# 拆分字段形式：供 redis-py 客户端构造参数使用
REDIS_DB_HOST: str = os.getenv("REDIS_DB_HOST", "127.0.0.1")
REDIS_DB_PORT: int = int(os.getenv("REDIS_DB_PORT", "6379"))
REDIS_DB_NUM: int = int(os.getenv("REDIS_DB_NUM", "0"))
# C10：默认密码改为空串（不再内置弱口令兜底）
REDIS_DB_PWD: str = os.getenv("REDIS_DB_PWD", "")

# Redis 连接参数聚合字典
redis_db_config: dict[str, Any] = {
    "host": REDIS_DB_HOST,
    "port": REDIS_DB_PORT,
    "db": REDIS_DB_NUM,
    "password": REDIS_DB_PWD,
}


def validate_pg_config() -> None:
    """校验 PostgreSQL 拆分配置（C10 fail-fast）。

    Raises:
        RuntimeError: 密码为空时抛出，错误信息写明需设置的环境变量
    """
    if not PG_PWD:
        raise RuntimeError(
            "PostgreSQL 密码未配置：请设置环境变量 PG_PWD 或直接提供 DATABASE_URL"
            "（安全策略禁止内置弱口令兜底）"
        )


def validate_redis_config() -> None:
    """校验 Redis 拆分配置（C10 fail-fast）。

    说明：Redis 允许无密码实例（password 为空且 REDIS_URL 未含凭据时仅告警不阻断，
    由部署方通过网络隔离保证安全）；但显式使用拆分字段连接且要求鉴权时必须提供密码。
    """
    if not REDIS_DB_PWD:
        import warnings

        warnings.warn(
            "Redis 未配置密码（REDIS_DB_PWD 为空）：请确认目标实例允许匿名访问，"
            "否则请设置 REDIS_DB_PWD 或在 REDIS_URL 中包含凭据",
            stacklevel=2,
        )

# ============================================================================
# 缓存类型枚举：供 cache_factory 选择实现
# ============================================================================
CACHE_TYPE_REDIS: str = "redis"
CACHE_TYPE_MEMORY: str = "memory"