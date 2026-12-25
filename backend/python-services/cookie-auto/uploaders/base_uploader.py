"""上传器抽象基类。

设计要点：
- 统一抽象基类（参考 MediaCrawler 的 AbstractCrawler 模式）
- 各平台上传器继承实现
- 复用 social-auto-upload 的上传逻辑（MIT License 可商用）
"""

from __future__ import annotations

import abc
from dataclasses import dataclass
from typing import Any


@dataclass
class PublishResult:
    """发布结果。"""

    success: bool
    platform_content_id: str | None = None  # 平台返回的内容 ID
    platform_content_url: str | None = None  # 平台内容 URL
    error_message: str | None = None
    raw_response: dict[str, Any] | None = None
    duration_ms: int = 0  # 耗时（毫秒）


@dataclass
class PublishTask:
    """发布任务。

    FIX-5：扩展 content_id 和 platform_account_id 字段，闭合数据环。
    FIX-8：扩展 SKILL_extracted 视频上传缺失能力字段。
    """

    task_id: str
    platform: str
    account: str
    video_path: str
    title: str
    description: str = ""
    tags: list[str] | None = None
    cover_path: str | None = None
    scheduled_at: str | None = None  # ISO 8601，None=立即发布
    group_id: str | None = None
    account_level: str = "main"  # main / sub / layman

    # FIX-5：数据环关键字段
    content_id: str | None = None  # 主项目内容 ID（用于关联 publish_records）
    platform_account_id: str | None = None  # 主项目账号 ID

    # FIX-8：SKILL_extracted 视频上传缺失能力
    # 笔记（图文）发布
    note_content: str | None = None  # 笔记正文
    image_paths: list[str] | None = None  # 笔记图片路径列表
    bgm: str | None = None  # BGM 音乐名（douyin note）

    # 缩略图（横版/竖版）
    thumbnail_landscape_path: str | None = None  # 4:3 横版缩略图
    thumbnail_portrait_path: str | None = None  # 3:4 竖版缩略图

    # 平台特定能力
    product_link: str | None = None  # douyin 产品链接
    product_title: str | None = None  # douyin 产品标题
    declaration: str | None = None  # douyin 声明选项
    tid: int | None = None  # bilibili 分类 ID
    category: str | None = None  # tencent 内容分类
    is_draft: bool = False  # tencent 是否保存为草稿
    short_title: str | None = None  # tencent 短标题
    visibility: str = "public"  # youtube 可见性 public/unlisted/private
    playlist: str | None = None  # youtube 播放列表

    # 发布类型：video / note
    publish_type: str = "video"  # video / note


class BaseUploader(abc.ABC):
    """上传器抽象基类。"""

    platform: str = ""

    @abc.abstractmethod
    async def publish(self, task: PublishTask, cookie_json: str) -> PublishResult:
        """执行发布。

        Args:
            task: 发布任务
            cookie_json: Cookie JSON 字符串

        Returns:
            发布结果
        """
        raise NotImplementedError

    @abc.abstractmethod
    async def check_cookie_valid(self, cookie_json: str) -> bool:
        """检测 Cookie 有效性。"""
        raise NotImplementedError

    @abc.abstractmethod
    async def generate_login_qrcode(self) -> str | None:
        """生成登录二维码。

        Returns:
            二维码内容（URL/Base64）或 None
        """
        raise NotImplementedError
