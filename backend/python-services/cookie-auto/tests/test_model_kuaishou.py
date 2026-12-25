"""快手平台数据模型单测。

覆盖点:
- KuaishouNote / KuaishouComment / KuaishouCreator 的必填字段缺失时抛 TypeError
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

from model.m_kuaishou import KuaishouComment, KuaishouCreator, KuaishouNote


# ============================================================
# KuaishouNote
# ============================================================

class TestKuaishouNote:
    """KuaishouNote dataclass 测试。"""

    def test_is_dataclass(self) -> None:
        assert is_dataclass(KuaishouNote)

    def test_required_field_photo_id(self) -> None:
        """photo_id 为必填字段,缺失应抛 TypeError。"""
        with pytest.raises(TypeError):
            KuaishouNote()  # type: ignore[call-arg]

    def test_default_values(self) -> None:
        """仅传必填字段时,其余字段应使用默认值。"""
        note = KuaishouNote(photo_id="p1")
        assert note.caption == ""
        assert note.photo_type == "video"
        assert note.create_time == ""
        assert note.user == {}
        assert note.like_count == 0
        assert note.comment_count == 0
        assert note.share_count == 0
        assert note.collect_count == 0
        assert note.view_count == 0

    def test_full_construction(self) -> None:
        """完整构造:模拟采集层映射快手 GraphQL 接口。"""
        note = KuaishouNote(
            photo_id="p1",
            caption="快手视频文案",
            photo_type="atlas",
            create_time="2026-07-30 14:00:00",
            user={"user_id": "u1", "nickname": "快手达人"},
            like_count=500,
            comment_count=50,
            share_count=10,
            collect_count=20,
            view_count=10000,
        )
        assert note.photo_id == "p1"
        assert note.caption == "快手视频文案"
        assert note.photo_type == "atlas"
        assert note.user["user_id"] == "u1"
        assert note.like_count == 500
        assert note.view_count == 10000

    def test_user_dict_independence(self) -> None:
        """field(default_factory=dict) 应为每个实例创建独立 dict。"""
        n1 = KuaishouNote(photo_id="p1")
        n2 = KuaishouNote(photo_id="p2")
        n1.user["key"] = "value"
        assert "key" not in n2.user

    def test_field_count(self) -> None:
        """字段总数应为 10。"""
        assert len(fields(KuaishouNote)) == 10

    def test_field_types(self) -> None:
        """类型标注正确性。"""
        hints = get_type_hints(KuaishouNote)
        assert hints["photo_id"] is str
        assert hints["caption"] is str
        assert hints["photo_type"] is str
        assert hints["like_count"] is int
        assert hints["view_count"] is int


# ============================================================
# KuaishouComment
# ============================================================

class TestKuaishouComment:
    """KuaishouComment dataclass 测试。"""

    def test_is_dataclass(self) -> None:
        assert is_dataclass(KuaishouComment)

    def test_required_fields(self) -> None:
        """comment_id 和 photo_id 为必填,缺失应抛 TypeError。"""
        with pytest.raises(TypeError):
            KuaishouComment()  # type: ignore[call-arg]
        with pytest.raises(TypeError):
            KuaishouComment(comment_id="c1")  # type: ignore[call-arg]

    def test_default_values(self) -> None:
        """仅传必填字段时,其余字段应使用默认值。"""
        comment = KuaishouComment(comment_id="c1", photo_id="p1")
        assert comment.content == ""
        assert comment.user == {}
        assert comment.like_count == 0
        assert comment.sub_comment_count == 0
        assert comment.create_time == ""

    def test_full_construction(self) -> None:
        """完整构造:模拟采集层映射快手评论接口。"""
        comment = KuaishouComment(
            comment_id="c1",
            photo_id="p1",
            content="快手评论内容",
            user={"user_id": "u1"},
            like_count=15,
            sub_comment_count=3,
            create_time="2026-07-30 14:30:00",
        )
        assert comment.comment_id == "c1"
        assert comment.photo_id == "p1"
        assert comment.content == "快手评论内容"
        assert comment.user["user_id"] == "u1"
        assert comment.like_count == 15
        assert comment.sub_comment_count == 3

    def test_user_dict_independence(self) -> None:
        """field(default_factory=dict) 应为每个实例创建独立 dict。"""
        c1 = KuaishouComment(comment_id="c1", photo_id="p1")
        c2 = KuaishouComment(comment_id="c2", photo_id="p2")
        c1.user["k"] = "v"
        assert "k" not in c2.user

    def test_field_count(self) -> None:
        """字段总数应为 7。"""
        assert len(fields(KuaishouComment)) == 7


# ============================================================
# KuaishouCreator
# ============================================================

class TestKuaishouCreator:
    """KuaishouCreator dataclass 测试。"""

    def test_is_dataclass(self) -> None:
        assert is_dataclass(KuaishouCreator)

    def test_required_field_user_id(self) -> None:
        """user_id 为必填字段,缺失应抛 TypeError。"""
        with pytest.raises(TypeError):
            KuaishouCreator()  # type: ignore[call-arg]

    def test_default_values(self) -> None:
        """仅传必填字段时,其余字段应使用默认值。"""
        creator = KuaishouCreator(user_id="u1")
        assert creator.nickname == ""
        assert creator.desc == ""
        assert creator.gender == ""
        assert creator.fan_count == 0
        assert creator.follow_count == 0
        assert creator.photo_count == 0
        assert creator.created_at == ""

    def test_full_construction(self) -> None:
        """完整构造:模拟采集层映射快手创作者接口。"""
        creator = KuaishouCreator(
            user_id="u1",
            nickname="快手大V",
            desc="快手创作者简介",
            gender="male",
            fan_count=200000,
            follow_count=50,
            photo_count=500,
            created_at="",
        )
        assert creator.user_id == "u1"
        assert creator.nickname == "快手大V"
        assert creator.fan_count == 200000
        assert creator.photo_count == 500
        assert creator.created_at == ""

    def test_field_count(self) -> None:
        """字段总数应为 8。"""
        assert len(fields(KuaishouCreator)) == 8

    def test_field_types(self) -> None:
        """类型标注正确性。"""
        hints = get_type_hints(KuaishouCreator)
        assert hints["user_id"] is str
        assert hints["nickname"] is str
        assert hints["fan_count"] is int
        assert hints["photo_count"] is int
