"""快手平台数据模型。

设计要点：
- 仅参考 MediaCrawler m_kuaishou.py 的字段语义，重写为 dataclass 实现
- 快手使用 photo_id 作为作品唯一标识（即便视频也叫 photo）
- 快手 GraphQL 接口字段命名较特殊（如 view_count 为 play 次数），
  本模型对字段做语义化命名，采集层负责映射
- user_id 为快手用户主键

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class KuaishouNote:
    """快手作品（视频/图文）。

    字段命名贴近快手 GraphQL 接口返回结构，便于采集层直接映射。
    """

    photo_id: str  # 作品唯一 ID（快手统称 photo）
    caption: str = ""  # 文案
    photo_type: str = "video"  # 类型：video / atlas（图集）
    create_time: str = ""  # 创建时间（已规整字符串）
    user: dict[str, Any] = field(default_factory=dict)  # 作者信息
    like_count: int = 0  # 点赞数
    comment_count: int = 0  # 评论数
    share_count: int = 0  # 分享数
    collect_count: int = 0  # 收藏数
    view_count: int = 0  # 播放数（快手特有，区分于点赞）


@dataclass
class KuaishouComment:
    """快手评论。

    sub_comment_count 用于判断是否需要继续抓取子评论。
    """

    comment_id: str  # 评论 ID
    photo_id: str  # 关联作品 ID
    content: str = ""  # 评论内容
    user: dict[str, Any] = field(default_factory=dict)  # 评论者信息
    like_count: int = 0  # 评论点赞数
    sub_comment_count: int = 0  # 子评论数
    create_time: str = ""  # 评论时间


@dataclass
class KuaishouCreator:
    """快手创作者。

    用于竞品监测与达人画像分析。
    """

    user_id: str  # 用户 ID
    nickname: str = ""  # 昵称
    desc: str = ""  # 个人简介
    gender: str = ""  # 性别
    fan_count: int = 0  # 粉丝数
    follow_count: int = 0  # 关注数
    photo_count: int = 0  # 作品数
    created_at: str = ""  # 账号信息（快手不公开注册时间，此字段采集层置空）
