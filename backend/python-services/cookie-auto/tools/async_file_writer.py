"""异步文件写入器模块。

信息时效: 截至 2026-07-28

设计意图：
- 将阻塞式磁盘 IO 卸载到线程池，避免 asyncio 事件循环被文件读写阻塞
- 采用 ThreadPoolExecutor 限定并发线程数，防止文件句柄耗尽
- 每个写操作原子化（先写临时文件再 rename），避免半写文件被读取
- JSON 统一 ensure_ascii=False + indent=2，保证中文可读与可审查
"""

from __future__ import annotations

import asyncio
import csv
import json
import os
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Optional

from ..core.logger import logger


# ----------------------------------------------------------------------------
# 模块级同步 IO 原语：仅被线程池调用，不直接暴露给外部
# ----------------------------------------------------------------------------

def _sync_write_json(file_path: str, data: Any) -> None:
    """同步写 JSON（原子写：临时文件 + rename）。"""
    tmp = file_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, file_path)


def _sync_write_csv(file_path: str, rows: list[dict], headers: Optional[list[str]]) -> None:
    """同步写 CSV。若未提供 headers 则从首行 keys 推导。"""
    if not rows and not headers:
        with open(file_path, "w", encoding="utf-8-sig", newline="") as f:
            pass
        return
    fieldnames = headers or list(rows[0].keys())
    tmp = file_path + ".tmp"
    with open(tmp, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
    os.replace(tmp, file_path)


def _sync_write_jsonl(file_path: str, items: list[dict]) -> None:
    """同步写 JSONL（每行一个 JSON 对象，覆盖写）。"""
    tmp = file_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        for item in items:
            f.write(json.dumps(item, ensure_ascii=False) + "\n")
    os.replace(tmp, file_path)


def _sync_append_jsonl(file_path: str, item: dict) -> None:
    """同步追加单行 JSONL（追加写，不覆盖已有内容）。"""
    with open(file_path, "a", encoding="utf-8") as f:
        f.write(json.dumps(item, ensure_ascii=False) + "\n")


def _sync_read_json(file_path: str) -> Any:
    """同步读 JSON。"""
    with open(file_path, "r", encoding="utf-8") as f:
        return json.load(f)


# ----------------------------------------------------------------------------
# 异步文件写入器：通过线程池实现非阻塞 IO
# ----------------------------------------------------------------------------

class AsyncFileWriter:
    """异步文件写入器。

    通过 ThreadPoolExecutor 将阻塞式文件 IO 卸载到后台线程，
    实现 asyncio 事件循环的非阻塞读写。等价于 asyncio.to_thread 的
    有界执行器形式，额外限定最大并发线程数以保护文件句柄资源。
    """

    def __init__(self, max_workers: int = 4) -> None:
        """初始化线程池。

        Args:
            max_workers: 最大后台线程数，默认 4，平衡并发与资源占用
        """
        self._executor = ThreadPoolExecutor(
            max_workers=max_workers, thread_name_prefix="async-file-writer"
        )
        logger.debug(f"AsyncFileWriter 已初始化，max_workers={max_workers}")

    async def write_json(self, file_path: str, data: Any) -> None:
        """异步写 JSON 文件（原子写）。"""
        await self._run(_sync_write_json, file_path, data)

    async def write_csv(
        self, file_path: str, rows: list[dict], headers: Optional[list[str]] = None
    ) -> None:
        """异步写 CSV 文件。utf-8-sig 编码以便 Excel 正确识别中文。"""
        await self._run(_sync_write_csv, file_path, rows, headers)

    async def write_jsonl(self, file_path: str, items: list[dict]) -> None:
        """异步写 JSONL 文件（覆盖写）。"""
        await self._run(_sync_write_jsonl, file_path, items)

    async def append_jsonl(self, file_path: str, item: dict) -> None:
        """异步追加单行到 JSONL 文件。"""
        await self._run(_sync_append_jsonl, file_path, item)

    async def read_json(self, file_path: str) -> Any:
        """异步读 JSON 文件，返回解析后的对象。"""
        return await self._run(_sync_read_json, file_path)

    async def close(self) -> None:
        """关闭线程池，释放资源。关闭后不可再写入。"""
        try:
            self._executor.shutdown(wait=True)
            logger.debug("AsyncFileWriter 线程池已关闭")
        except Exception as exc:
            logger.error(f"AsyncFileWriter 关闭异常: {exc}")

    async def _run(self, func: Any, *args: Any) -> Any:
        """将同步函数提交到线程池执行并 await 结果。

        设计意图：统一封装 run_in_executor 调用，集中处理异常与上下文日志。
        """
        loop = asyncio.get_running_loop()
        try:
            return await loop.run_in_executor(self._executor, func, *args)
        except Exception as exc:
            logger.error(f"AsyncFileWriter 执行 {func.__name__} 失败: {exc}")
            raise


__all__ = ["AsyncFileWriter"]