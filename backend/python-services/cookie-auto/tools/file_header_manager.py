"""文件头（Magic Number）管理器。

设计要点
-------
- 通过文件头几字节判断文件真实类型（不依赖扩展名）
- 支持常见图片、视频、音频、文档格式识别
- 用于上传前校验文件类型是否符合平台要求
- 防止用户/上游通过修改扩展名绕过类型检查

参考来源：
- Wikipedia 文件签名列表（公开标准，无版权风险）
  https://en.wikipedia.org/wiki/List_of_file_signatures
- Python imghdr 模块源码思想

信息时效: 截至 2026-07-28
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class FileSignature:
    """文件签名定义。"""

    extension: str  # 文件扩展名（如 "jpg"）
    mime_type: str  # MIME 类型（如 "image/jpeg"）
    magic_bytes: bytes  # 文件头魔数
    offset: int = 0  # 偏移量（默认 0，从文件开头匹配）
    description: str = ""  # 文件类型描述


# 常见文件签名表（按匹配优先级排序）
_FILE_SIGNATURES: list[FileSignature] = [
    # === 图片格式 ===
    FileSignature("jpg", "image/jpeg", b"\xff\xd8\xff", description="JPEG 图片"),
    FileSignature("png", "image/png", b"\x89PNG\r\n\x1a\n", description="PNG 图片"),
    FileSignature("gif", "image/gif", b"GIF87a", description="GIF87a 图片"),
    FileSignature("gif", "image/gif", b"GIF89a", description="GIF89a 图片"),
    FileSignature("bmp", "image/bmp", b"BM", description="BMP 图片"),
    FileSignature("webp", "image/webp", b"RIFF", offset=0, description="WebP 图片"),
    # WebP 的 RIFF 后 4 字节是 WEBP，需要在偏移 8 处匹配
    FileSignature("webp", "image/webp", b"WEBP", offset=8, description="WebP 图片"),
    FileSignature("tiff", "image/tiff", b"II*\x00", description="TIFF 图片 (LE)"),
    FileSignature("tiff", "image/tiff", b"MM\x00*", description="TIFF 图片 (BE)"),

    # === 视频格式 ===
    FileSignature("mp4", "video/mp4", b"ftyp", offset=4, description="MP4 视频"),
    FileSignature("mov", "video/quicktime", b"qt  ", offset=4, description="QuickTime 视频"),
    FileSignature("avi", "video/x-msvideo", b"RIFF", description="AVI 视频"),
    # AVI 的 RIFF 后 4 字节是 AVI
    FileSignature("avi", "video/x-msvideo", b"AVI ", offset=8, description="AVI 视频"),
    FileSignature("mkv", "video/x-matroska", b"\x1aE\xdf\xa3", description="Matroska/MKV 视频"),
    FileSignature("flv", "video/x-flv", b"FLV", description="Flash 视频"),
    FileSignature("webm", "video/webm", b"\x1aE\xdf\xa3", description="WebM 视频"),

    # === 音频格式 ===
    FileSignature("mp3", "audio/mpeg", b"ID3", description="MP3 音频 (ID3)"),
    FileSignature("mp3", "audio/mpeg", b"\xff\xfb", description="MP3 音频"),
    FileSignature("wav", "audio/wav", b"RIFF", description="WAV 音频"),
    FileSignature("wav", "audio/wav", b"WAVE", offset=8, description="WAV 音频"),
    FileSignature("ogg", "audio/ogg", b"OggS", description="OGG 音频"),
    FileSignature("flac", "audio/flac", b"fLaC", description="FLAC 音频"),

    # === 文档格式 ===
    FileSignature("pdf", "application/pdf", b"%PDF", description="PDF 文档"),
    FileSignature("doc", "application/msword", b"\xd0\xcf\x11\xe0", description="DOC 文档"),
    FileSignature("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                  b"PK\x03\x04", description="DOCX 文档"),
    FileSignature("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                  b"PK\x03\x04", description="XLSX 文档"),
    FileSignature("zip", "application/zip", b"PK\x03\x04", description="ZIP 压缩包"),
    FileSignature("gzip", "application/gzip", b"\x1f\x8b", description="GZIP 压缩包"),
]


def detect_file_type(file_path: str) -> Optional[FileSignature]:
    """通过文件头判断文件类型。

    Args:
        file_path: 文件路径

    Returns:
        匹配的 FileSignature，无法识别返回 None
    """
    if not os.path.isfile(file_path):
        return None

    try:
        with open(file_path, "rb") as f:
            header = f.read(32)  # 读取前 32 字节足以识别大多数格式
    except Exception:
        return None

    return detect_file_type_from_bytes(header)


def detect_file_type_from_bytes(header: bytes) -> Optional[FileSignature]:
    """通过文件头字节判断文件类型。

    Args:
        header: 文件头字节（前 32 字节足够）

    Returns:
        匹配的 FileSignature，无法识别返回 None
    """
    if not header:
        return None

    for sig in _FILE_SIGNATURES:
        offset = sig.offset
        magic_len = len(sig.magic_bytes)
        if len(header) < offset + magic_len:
            continue
        if header[offset:offset + magic_len] == sig.magic_bytes:
            return sig

    return None


def is_image(file_path: str) -> bool:
    """判断文件是否为图片。"""
    sig = detect_file_type(file_path)
    return sig is not None and sig.mime_type.startswith("image/")


def is_video(file_path: str) -> bool:
    """判断文件是否为视频。"""
    sig = detect_file_type(file_path)
    return sig is not None and sig.mime_type.startswith("video/")


def is_audio(file_path: str) -> bool:
    """判断文件是否为音频。"""
    sig = detect_file_type(file_path)
    return sig is not None and sig.mime_type.startswith("audio/")


def get_mime_type(file_path: str) -> str:
    """获取文件 MIME 类型，无法识别返回 application/octet-stream。"""
    sig = detect_file_type(file_path)
    return sig.mime_type if sig else "application/octet-stream"


def validate_file_type(
    file_path: str,
    allowed_extensions: list[str],
) -> bool:
    """校验文件类型是否在允许列表中。

    Args:
        file_path: 文件路径
        allowed_extensions: 允许的扩展名列表（如 ["jpg", "png"]）

    Returns:
        True 文件类型允许，False 不允许
    """
    sig = detect_file_type(file_path)
    if sig is None:
        return False

    return sig.extension.lower() in [ext.lower() for ext in allowed_extensions]


__all__ = [
    "FileSignature",
    "detect_file_type",
    "detect_file_type_from_bytes",
    "is_image",
    "is_video",
    "is_audio",
    "get_mime_type",
    "validate_file_type",
]
