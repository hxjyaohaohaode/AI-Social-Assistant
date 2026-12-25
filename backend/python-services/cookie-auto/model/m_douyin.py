"""抖音平台数据模型。

设计要点：
- 仅参考 MediaCrawler m_douyin.py 的字段语义，重写为 dataclass 实现
- 抖音使用 aweme_id 作为作品唯一标识
- 字段命名贴近抖音 GraphQL / REST 接口返回结构，便于采集层直接映射
- user_id 为抖音用户主键（sec_uid 为加密副键，单独保留）

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class DouyinNote:
    """抖音作品（视频/图文）。

    字段命名贴近抖音接口返回结构，便于采集层直接映射。
    """

    aweme_id: str  # 作品唯一 ID
    desc: str = ""  # 文案
    aweme_type: str = "video"  # 类型：video / image（图集）
    create_time: str = ""  # 创建时间（已规整字符串）
    author: dict[str, Any] = field(default_factory=dict)  # 作者信息
    like_count: int = 0  # 点赞数
    comment_count: int = 0  # 评论数
    share_count: int = 0  # 分享数
    collect_count: int = 0  # 收藏数
    play_count: int = 0  # 播放数


@dataclass
class DouyinComment:
    """抖音评论。

    reply_comment_id 用于关联父评论，便于抓取子评论树。
    """

    cid: str  # 评论 ID
    aweme_id: str  # 关联作品 ID
    text: str = ""  # 评论内容
    user: dict[str, Any] = field(default_factory=dict)  # 评论者信息
    digg_count: int = 0  # 评论点赞数
    reply_comment_id: str = ""  # 父评论 ID（无则为空）
    create_time: str = ""  # 评论时间


@dataclass
class DouyinCreator:
    """抖音创作者。

    用于竞品监测与达人画像分析。
    """

    uid: str  # 用户 ID
    sec_uid: str = ""  # 加密用户副键（抖音接口常用）
    nickname: str = ""  # 昵称
    signature: str = ""  # 个人简介
    gender: str = ""  # 性别
    follower_count: int = 0  # 粉丝数
    following_count: int = 0  # 关注数
    aweme_count: int = 0  # 作品数
    total_favorited: int = 0  # 累计获赞数
