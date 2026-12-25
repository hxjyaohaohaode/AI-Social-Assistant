"""SQLAlchemy 异步数据库会话管理。

设计要点：
- 与主项目共享 PostgreSQL（决策确认）
- 使用 SQLAlchemy 2.0 异步引擎
- asyncpg 驱动
- 会话生命周期管理
"""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from .config import STATIC_CONFIG
from .logger import logger


# 全局引擎与会话工厂（启动时初始化）
_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None


async def init_db() -> None:
    """初始化数据库引擎与会话工厂。

    在子系统启动时调用一次。
    """
    global _engine, _session_factory

    if _engine is not None:
        logger.warning("数据库已初始化，跳过重复初始化")
        return

    # 将 postgresql:// 转换为 postgresql+asyncpg://
    db_url = STATIC_CONFIG.database_url
    if db_url.startswith("postgresql://"):
        db_url = db_url.replace("postgresql://", "postgresql+asyncpg://", 1)
    elif db_url.startswith("postgres://"):
        db_url = db_url.replace("postgres://", "postgresql+asyncpg://", 1)

    _engine = create_async_engine(
        db_url,
        echo=False,
        pool_size=10,
        max_overflow=20,
        pool_pre_ping=True,  # 连接前检测可用性
        pool_recycle=3600,   # 1 小时回收连接
    )

    _session_factory = async_sessionmaker(
        _engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    logger.info("数据库引擎已初始化")


async def close_db() -> None:
    """关闭数据库引擎。在子系统关闭时调用。"""
    global _engine, _session_factory

    if _engine is not None:
        await _engine.dispose()
        _engine = None
        _session_factory = None
        logger.info("数据库引擎已关闭")


@asynccontextmanager
async def get_session() -> AsyncIterator[AsyncSession]:
    """获取数据库会话上下文管理器。

    用法：
        async with get_session() as session:
            result = await session.execute(text("SELECT 1"))
    """
    if _session_factory is None:
        raise RuntimeError("数据库未初始化，请先调用 init_db()")

    session = _session_factory()
    try:
        yield session
        await session.commit()
    except Exception:
        await session.rollback()
        raise
    finally:
        await session.close()


async def check_db_health() -> bool:
    """数据库健康检查。"""
    if _engine is None:
        return False

    try:
        async with get_session() as session:
            result = await session.execute(text("SELECT 1"))
            return result.scalar() == 1
    except Exception as e:
        logger.error(f"数据库健康检查失败: {e}")
        return False
