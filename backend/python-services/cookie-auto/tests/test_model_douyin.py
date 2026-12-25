"""抖音平台数据模型单测。

覆盖点:
- DouyinNote / DouyinComment / DouyinCreator 的必填字段(无默认值)缺失时抛 TypeError
- 默认值正确性(空字符串 / 0 / 空 dict)
- dict 类型字段的独立性(field(default_factory=dict) 不共享实例)
- int 类型字段的类型标注
- 完整构造场景(模拟采集层映射)

信息时效: 截至 2026-07-30
"""

from __future__ import annotations

from dataclasses import fields, is_dataclass
from typing import get_type_hints

import pytest

from model.m_douyin import DouyinComment, DouyinCreator, DouyinNote


# ============================================================
# DouyinNote
# ============================================================

class TestDouyinNote:
    """DouyinNote dataclass 测试。"""

    def test_is_dataclass(self) -> None:
        assert is_dataclass(DouyinNote)

    def test_required_field_aweme_id(self) -> None:
        """aweme_id 为必填字段,缺失应抛 TypeError。"""
        with pytest.raises(TypeError):
            DouyinNote()  # type: ignore[call-arg]

    def test_default_values(self) -> None:
        """仅传必填字段时,其余字段应使用默认值。"""
        note = DouyinNote(aweme_id="7234567890123456789")
        assert note.desc == ""
        assert note.aweme_type == "video"
        assert note.create_time == ""
        assert note.author == {}
        assert note.like_count == 0
        assert note.comment_count == 0
        assert note.share_count == 0
        assert note.collect_count == 0
        assert note.play_count == 0

    def test_full_construction(self) -> None:
        """完整构造:模拟采集层映射抖音接口返回。"""
        note = DouyinNote(
            aweme_id="7234567890123456789",
            desc="测试文案",
            aweme_type="image",
            create_time="2026-07-30 12:00:00",
            author={"uid": "123", "nickname": "测试作者"},
            like_count=100,
            comment_count=20,
            share_count=5,
            collect_count=15,
            play_count=5000,
        )
        assert note.aweme_id == "7234567890123456789"
        assert note.desc == "测试文案"
        assert note.aweme_type == "image"
        assert note.author["uid"] == "123"
        assert note.like_count == 100
        assert note.play_count == 5000

    def test_author_dict_independence(self) -> None:
        """field(default_factory=dict) 应为每个实例创建独立 dict。"""
        n1 = DouyinNote(aweme_id="a1")
        n2 = DouyinNote(aweme_id="a2")
        n1.author["key"] = "value"
        assert "key" not in n2.author

    def test_field_count(self) -> None:
        """字段总数应为 10(aweme_id + 9 个可选字段)。"""
        assert len(fields(DouyinNote)) == 10

    def test_field_types(self) -> None:
        """类型标注正确性。"""
        hints = get_type_hints(DouyinNote)
        assert hints["aweme_id"] is str
        assert hints["desc"] is str
        assert hints["aweme_type"] is str
        assert hints["like_count"] is int
        assert hints["comment_count"] is int
        assert hints["play_count"] is int


# ============================================================
# DouyinComment
# ============================================================

class TestDouyinComment:
    """DouyinComment dataclass 测试。"""

    def test_is_dataclass(self) -> None:
        assert is_dataclass(DouyinComment)

    def test_required_fields(self) -> None:
        """cid 和 aweme_id 为必填,缺失应抛 TypeError。"""
        with pytest.raises(TypeError):
            DouyinComment()  # type: ignore[call-arg]
        with pytest.raises(TypeError):
            DouyinComment(cid="c1")  # type: ignore[call-arg]

    def test_default_values(self) -> None:
        """仅传必填字段时,其余字段应使用默认值。"""
        comment = DouyinComment(cid="c1", aweme_id="a1")
        assert comment.text == ""
        assert comment.user == {}
        assert comment.digg_count == 0
        assert comment.reply_comment_id == ""
        assert comment.create_time == ""

    def test_full_construction(self) -> None:
        """完整构造:模拟采集层映射抖音评论接口。"""
        comment = DouyinComment(
            cid="c1",
            aweme_id="a1",
            text="好视频!",
            user={"uid": "u1", "nickname": "评论者"},
            digg_count=50,
            reply_comment_id="parent_cid",
            create_time="2026-07-30 12:30:00",
        )
        assert comment.cid == "c1"
        assert comment.aweme_id == "a1"
        assert comment.text == "好视频!"
        assert comment.user["uid"] == "u1"
        assert comment.digg_count == 50
        assert comment.reply_comment_id == "parent_cid"

    def test_user_dict_independence(self) -> None:
        """field(default_factory=dict) 应为每个实例创建独立 dict。"""
        c1 = DouyinComment(cid="c1", aweme_id="a1")
        c2 = DouyinComment(cid="c2", aweme_id="a2")
        c1.user["k"] = "v"
        assert "k" not in c2.user

    def test_field_count(self) -> None:
        """字段总数应为 7。"""
        assert len(fields(DouyinComment)) == 7


# ============================================================
# DouyinCreator
# ============================================================

class TestDouyinCreator:
    """DouyinCreator dataclass 测试。"""

    def test_is_dataclass(self) -> None:
        assert is_dataclass(DouyinCreator)

    def test_required_field_uid(self) -> None:
        """uid 为必填字段,缺失应抛 TypeError。"""
        with pytest.raises(TypeError):
            DouyinCreator()  # type: ignore[call-arg]

    def test_default_values(self) -> None:
        """仅传必填字段时,其余字段应使用默认值。"""
        creator = DouyinCreator(uid="u1")
        assert creator.sec_uid == ""
        assert creator.nickname == ""
        assert creator.signature == ""
        assert creator.gender == ""
        assert creator.follower_count == 0
        assert creator.following_count == 0
        assert creator.aweme_count == 0
        assert creator.total_favorited == 0

    def test_full_construction(self) -> None:
        """完整构造:模拟采集层映射抖音创作者接口。"""
        creator = DouyinCreator(
            uid="u1",
            sec_uid="MS4wLjABAAAA",
            nickname="测试达人",
            signature="这是简介",
            gender="male",
            follower_count=100000,
            following_count=200,
            aweme_count=150,
            total_favorited=5000000,
        )
        assert creator.uid == "u1"
        assert creator.sec_uid == "MS4wLjABAAAA"
        assert creator.nickname == "测试达人"
        assert creator.follower_count == 100000
        assert creator.total_favorited == 5000000

    def test_field_count(self) -> None:
        """字段总数应为 9。"""
        assert len(fields(DouyinCreator)) == 9

    def test_field_types(self) -> None:
        """类型标注正确性。"""
        hints = get_type_hints(DouyinCreator)
        assert hints["uid"] is str
        assert hints["sec_uid"] is str
        assert hints["follower_count"] is int
        assert hints["aweme_count"] is int
