"""小红书平台数据模型单测。

覆盖点:
- XhsNote / XhsComment / XhsCreator 的必填字段缺失时抛 TypeError
- 默认值正确性(空字符串 / 0 / 空 dict)
- dict 类型字段的实例独立性
- 字段类型标注
- 完整构造场景

信息时效: 截至 2026-07-30
"""

from __future__ import annotations

from dataclasses import fields, is_dataclass
from typing import get_type_hints

import pytest

from model.m_xiaohongshu import XhsComment, XhsCreator, XhsNote


# ============================================================
# XhsNote
# ============================================================

class TestXhsNote:
    """XhsNote dataclass 测试。"""

    def test_is_dataclass(self) -> None:
        assert is_dataclass(XhsNote)

    def test_required_field_note_id(self) -> None:
        """note_id 为必填字段,缺失应抛 TypeError。"""
        with pytest.raises(TypeError):
            XhsNote()  # type: ignore[call-arg]

    def test_default_values(self) -> None:
        """仅传必填字段时,其余字段应使用默认值。"""
        note = XhsNote(note_id="note_abc123")
        assert note.title == ""
        assert note.desc == ""
        assert note.note_type == "normal"
        assert note.create_time == ""
        assert note.user == {}
        assert note.liked_count == 0
        assert note.comment_count == 0
        assert note.share_count == 0
        assert note.collected_count == 0

    def test_full_construction(self) -> None:
        """完整构造:模拟采集层映射小红书笔记接口。"""
        note = XhsNote(
            note_id="note_abc123",
            title="测试笔记标题",
            desc="测试描述",
            note_type="video",
            create_time="2026-07-30 10:00:00",
            user={"user_id": "u1", "nickname": "小红书博主"},
            liked_count=2000,
            comment_count=100,
            share_count=50,
            collected_count=300,
        )
        assert note.note_id == "note_abc123"
        assert note.title == "测试笔记标题"
        assert note.note_type == "video"
        assert note.user["user_id"] == "u1"
        assert note.liked_count == 2000
        assert note.collected_count == 300

    def test_user_dict_independence(self) -> None:
        """field(default_factory=dict) 应为每个实例创建独立 dict。"""
        n1 = XhsNote(note_id="n1")
        n2 = XhsNote(note_id="n2")
        n1.user["key"] = "value"
        assert "key" not in n2.user

    def test_field_count(self) -> None:
        """字段总数应为 10。"""
        assert len(fields(XhsNote)) == 10

    def test_field_types(self) -> None:
        """类型标注正确性。"""
        hints = get_type_hints(XhsNote)
        assert hints["note_id"] is str
        assert hints["title"] is str
        assert hints["note_type"] is str
        assert hints["liked_count"] is int
        assert hints["collected_count"] is int


# ============================================================
# XhsComment
# ============================================================

class TestXhsComment:
    """XhsComment dataclass 测试。"""

    def test_is_dataclass(self) -> None:
        assert is_dataclass(XhsComment)

    def test_required_fields(self) -> None:
        """comment_id 和 note_id 为必填,缺失应抛 TypeError。"""
        with pytest.raises(TypeError):
            XhsComment()  # type: ignore[call-arg]
        with pytest.raises(TypeError):
            XhsComment(comment_id="c1")  # type: ignore[call-arg]

    def test_default_values(self) -> None:
        """仅传必填字段时,其余字段应使用默认值。"""
        comment = XhsComment(comment_id="c1", note_id="n1")
        assert comment.content == ""
        assert comment.user == {}
        assert comment.like_count == 0
        assert comment.sub_comment_count == 0
        assert comment.create_time == ""

    def test_full_construction(self) -> None:
        """完整构造:模拟采集层映射小红书评论接口。"""
        comment = XhsComment(
            comment_id="c1",
            note_id="n1",
            content="好喜欢这篇笔记!",
            user={"user_id": "u1"},
            like_count=30,
            sub_comment_count=5,
            create_time="2026-07-30 11:00:00",
        )
        assert comment.comment_id == "c1"
        assert comment.note_id == "n1"
        assert comment.content == "好喜欢这篇笔记!"
        assert comment.user["user_id"] == "u1"
        assert comment.like_count == 30
        assert comment.sub_comment_count == 5

    def test_user_dict_independence(self) -> None:
        """field(default_factory=dict) 应为每个实例创建独立 dict。"""
        c1 = XhsComment(comment_id="c1", note_id="n1")
        c2 = XhsComment(comment_id="c2", note_id="n2")
        c1.user["k"] = "v"
        assert "k" not in c2.user

    def test_field_count(self) -> None:
        """字段总数应为 7。"""
        assert len(fields(XhsComment)) == 7


# ============================================================
# XhsCreator
# ============================================================

class TestXhsCreator:
    """XhsCreator dataclass 测试。"""

    def test_is_dataclass(self) -> None:
        assert is_dataclass(XhsCreator)

    def test_required_field_user_id(self) -> None:
        """user_id 为必填字段,缺失应抛 TypeError。"""
        with pytest.raises(TypeError):
            XhsCreator()  # type: ignore[call-arg]

    def test_default_values(self) -> None:
        """仅传必填字段时,其余字段应使用默认值。"""
        creator = XhsCreator(user_id="u1")
        assert creator.nickname == ""
        assert creator.desc == ""
        assert creator.gender == ""
        assert creator.fans == 0
        assert creator.follows == 0
        assert creator.interaction == 0
        assert creator.notes == 0

    def test_full_construction(self) -> None:
        """完整构造:模拟采集层映射小红书创作者接口。"""
        creator = XhsCreator(
            user_id="u1",
            nickname="小红书达人",
            desc="美妆/穿搭分享",
            gender="female",
            fans=50000,
            follows=100,
            interaction=200000,
            notes=300,
        )
        assert creator.user_id == "u1"
        assert creator.nickname == "小红书达人"
        assert creator.fans == 50000
        assert creator.interaction == 200000
        assert creator.notes == 300

    def test_field_count(self) -> None:
        """字段总数应为 8。"""
        assert len(fields(XhsCreator)) == 8

    def test_field_types(self) -> None:
        """类型标注正确性。"""
        hints = get_type_hints(XhsCreator)
        assert hints["user_id"] is str
        assert hints["nickname"] is str
        assert hints["fans"] is int
        assert hints["notes"] is int
