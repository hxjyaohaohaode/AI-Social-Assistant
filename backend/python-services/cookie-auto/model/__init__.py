"""平台数据模型汇总导出。

设计要点：
- 仅参考 MediaCrawler 的 model/ 分层架构（按平台拆分文件）
- 实现完全重写：使用 dataclass 替代 pydantic，避免 LICENSE 1.1 合规风险
- 每个平台三类核心实体：Note（内容）/ Comment（评论）/ Creator（创作者）
- 字段命名与 crawlers/base_crawler.py 的 CrawlResult 对齐，便于转换

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

# TODO(P1-04): bilibili/weibo/zhihu/tieba 平台模型尚未实现，
# 待对应 m_*.py 文件创建后再恢复导入，避免 ImportError 阻断包加载。
from model.m_douyin import DouyinComment, DouyinCreator, DouyinNote
from model.m_kuaishou import KuaishouComment, KuaishouCreator, KuaishouNote
from model.m_xiaohongshu import XhsComment, XhsCreator, XhsNote

__all__ = [
    "XhsNote",
    "XhsComment",
    "XhsCreator",
    "DouyinNote",
    "DouyinComment",
    "DouyinCreator",
    "KuaishouNote",
    "KuaishouComment",
    "KuaishouCreator",
]
