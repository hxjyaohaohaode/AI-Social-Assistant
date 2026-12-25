"""小红书平台数据模型。

设计要点：
- 仅参考 MediaCrawler m_xiaohongshu.py 的字段语义，重写为 dataclass 实现
- 小红书使用 note_id 作为笔记唯一标识
- 字段命名贴近小红书 Web API 接口返回结构，便于采集层直接映射
- 小红书笔记区分视频笔记与图文笔记（type 字段）

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class XhsNote:
    """小红书笔记（视频/图文）。

    字段命名贴近小红书接口返回结构，便于采集层直接映射。
    """

    note_id: str  # 笔记唯一 ID
    title: str = ""  # 标题
    desc: str = ""  # 描述（文案）
    note_type: str = "normal"  # 类型：normal（图文）/ video（视频）
    create_time: str = ""  # 创建时间（已规整字符串）
    user: dict[str, Any] = field(default_factory=dict)  # 作者信息
    liked_count: int = 0  # 点赞数
    comment_count: int = 0  # 评论数
    share_count: int = 0  # 分享数
    collected_count: int = 0  # 收藏数


@dataclass
class XhsComment:
    """小红书评论。

    sub_comment_count 用于判断是否需要继续抓取子评论。
    """

    comment_id: str  # 评论 ID
    note_id: str  # 关联笔记 ID
    content: str = ""  # 评论内容
    user: dict[str, Any] = field(default_factory=dict)  # 评论者信息
    like_count: int = 0  # 评论点赞数
    sub_comment_count: int = 0  # 子评论数
    create_time: str = ""  # 评论时间


@dataclass
class XhsCreator:
    """小红书创作者。

    用于竞品监测与达人画像分析。
    """

    user_id: str  # 用户 ID
    nickname: str = ""  # 昵称
    desc: str = ""  # 个人简介
    gender: str = ""  # 性别
    fans: int = 0  # 粉丝数
    follows: int = 0  # 关注数
    interaction: int = 0  # 获赞与收藏数
    notes: int = 0  # 笔记数
