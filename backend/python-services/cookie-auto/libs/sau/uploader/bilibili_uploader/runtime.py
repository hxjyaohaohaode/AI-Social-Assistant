from __future__ import annotations

import asyncio
import hashlib
import os
import platform
import shutil
import stat
import subprocess
import tarfile
import tempfile
import zipfile
from pathlib import Path
from typing import Any, Optional

import requests


# B3：默认版本从 'latest' 改为固定 tag 常量 —— 避免上游发新版导致行为漂移/供应链风险。
# 注意：升级 biliup 版本必须人工评估后修改此常量并回归测试！
BILIUP_VERSION = "v20240815"

# 下载产物 SHA256 校验环境变量（设置则强制比对，不匹配删除文件并抛错）
BILIUP_SHA256_ENV = "BILIUP_SHA256"

GITHUB_RELEASE_API = f"https://api.github.com/repos/biliup/biliup/releases/tags/{BILIUP_VERSION}"


def get_biliup_runtime_root() -> Path:
    return Path.home() / ".social-auto-upload" / "tools" / "biliup"


def _normalize_system(system_name: str | None = None) -> str:
    system_value = (system_name or platform.system()).strip().lower()
    if system_value == "darwin":
        return "macos"
    return system_value


def _normalize_machine(machine_name: str | None = None) -> str:
    machine_value = (machine_name or platform.machine()).strip().lower()
    aliases = {
        "amd64": "x86_64",
        "x64": "x86_64",
        "arm64": "aarch64",
    }
    return aliases.get(machine_value, machine_value)


def _build_platform_key(system_name: str | None = None, machine_name: str | None = None) -> str:
    return f"{_normalize_system(system_name)}-{_normalize_machine(machine_name)}"


def build_biliup_runtime_path(system_name: str | None = None) -> Path:
    executable_name = "biliup.exe" if _normalize_system(system_name) == "windows" else "biliup"
    return get_biliup_runtime_root() / _build_platform_key(system_name) / executable_name


def _build_biliup_version_path(system_name: str | None = None) -> Path:
    return build_biliup_runtime_path(system_name).with_name("version.txt")


def _select_release_asset(assets: list[dict]) -> dict:
    platform_key = _build_platform_key()
    preferred_patterns = {
        "windows-x86_64": ("x86_64-windows.zip",),
        "linux-x86_64": ("x86_64-linux.tar.xz",),
        "linux-aarch64": ("aarch64-linux.tar.xz",),
        "linux-arm": ("arm-linux.tar.xz",),
        "macos-x86_64": ("x86_64-macos.tar.xz",),
        "macos-aarch64": ("aarch64-macos.tar.xz",),
    }
    patterns = preferred_patterns.get(platform_key)
    if not patterns:
        raise RuntimeError(f"Unsupported biliup platform: {platform_key}")

    for asset in assets:
        asset_name = asset.get("name", "")
        if any(pattern in asset_name for pattern in patterns):
            return {
                "asset_name": asset_name,
                "asset_url": asset.get("browser_download_url", ""),
            }

    raise RuntimeError(f"No matching biliup release asset found for platform: {platform_key}")


def fetch_latest_release() -> dict:
    response = requests.get(
        GITHUB_RELEASE_API,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": "social-auto-upload",
        },
        timeout=30,
    )
    response.raise_for_status()
    payload = response.json()
    selected_asset = _select_release_asset(payload.get("assets", []))
    return {
        "tag_name": payload.get("tag_name", ""),
        "asset_name": selected_asset["asset_name"],
        "asset_url": selected_asset["asset_url"],
    }


def read_local_biliup_version() -> str | None:
    version_path = _build_biliup_version_path()
    if not version_path.exists():
        return None
    return version_path.read_text(encoding="utf-8").strip() or None


def write_local_biliup_version(version: str) -> None:
    version_path = _build_biliup_version_path()
    version_path.parent.mkdir(parents=True, exist_ok=True)
    version_path.write_text(version, encoding="utf-8")


def _pick_executable(extract_root: Path) -> Path:
    candidates = []
    for path in extract_root.rglob("*"):
        if not path.is_file():
            continue
        lower_name = path.name.lower()
        if lower_name in {"biliup", "biliup.exe", "biliupr", "biliupr.exe"}:
            candidates.append(path)
    if not candidates:
        raise RuntimeError("Downloaded biliup archive does not contain a runnable executable")
    candidates.sort(key=lambda item: len(str(item)))
    return candidates[0]


def _sha256_of_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file_obj:
        for chunk in iter(lambda: file_obj.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download_biliup_asset(release: dict, destination: Path) -> Path:
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="biliup-download-") as temp_dir:
        temp_root = Path(temp_dir)
        archive_path = temp_root / release["asset_name"]
        with requests.get(release["asset_url"], stream=True, timeout=120) as response:
            response.raise_for_status()
            with archive_path.open("wb") as file_obj:
                for chunk in response.iter_content(chunk_size=1024 * 1024):
                    if chunk:
                        file_obj.write(chunk)

        # B3：BILIUP_SHA256 设置则强制校验下载产物，不匹配删除文件并抛错
        expected_sha256 = os.getenv(BILIUP_SHA256_ENV, "").strip().lower()
        if expected_sha256:
            actual_sha256 = _sha256_of_file(archive_path)
            if actual_sha256 != expected_sha256:
                archive_path.unlink(missing_ok=True)
                raise RuntimeError(
                    f"biliup 下载产物 SHA256 校验失败：期望 {expected_sha256}，实际 {actual_sha256}，"
                    f"已删除被污染文件（如需跳过请清除 {BILIUP_SHA256_ENV} 环境变量）"
                )

        extract_root = temp_root / "extract"
        extract_root.mkdir(parents=True, exist_ok=True)
        if archive_path.suffix.lower() == ".zip":
            with zipfile.ZipFile(archive_path) as zip_file:
                zip_file.extractall(extract_root)
        else:
            # B3：filter="data" 阻止压缩包内路径穿越/符号链接攻击（CVE-2007-4559 缓解）
            with tarfile.open(archive_path, "r:xz") as tar_file:
                tar_file.extractall(extract_root, filter="data")

        extracted_binary = _pick_executable(extract_root)
        temp_binary = destination.with_suffix(f"{destination.suffix}.tmp")
        shutil.copy2(extracted_binary, temp_binary)
        temp_binary.replace(destination)
        if _normalize_system() != "windows":
            destination.chmod(destination.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return destination


def ensure_biliup_binary(force_check: bool = True) -> Path:
    binary_path = build_biliup_runtime_path()
    local_version = read_local_biliup_version()

    # 默认优先复用本地已存在的 biliup，避免每次执行都去请求 GitHub release。
    if binary_path.exists() and not force_check:
        return binary_path

    try:
        release = fetch_latest_release()
    except Exception:
        # 如果本地已经有可执行的 biliup，就在 GitHub 限流/网络失败时直接复用本地版本。
        if binary_path.exists():
            return binary_path
        raise

    latest_version = release["tag_name"]
    if binary_path.exists() and local_version == latest_version:
        return binary_path

    download_biliup_asset(release, binary_path)
    write_local_biliup_version(latest_version)
    return binary_path


def run_biliup_command(arguments: list[str], interactive: bool = False) -> subprocess.CompletedProcess[str]:
    binary_path = ensure_biliup_binary(force_check=False)
    command = [str(binary_path), *arguments]
    if interactive:
        return subprocess.run(command, check=False)
    return subprocess.run(
        command,
        check=False,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )


class BilibiliVideo:
    """兼容类（B3）：对齐旧版 sau 的 BilibiliVideo 符号名。

    背景：
        上层 uploaders/bilibili_uploader.py 通过
        `from uploader.bilibili_uploader.runtime import BilibiliVideo` 获取上传器类，
        但当前 runtime 实际导出的是 biliup 命令行封装函数，缺少该符号，
        导致 ImportError 被 registry 吞掉、bilibili 平台静默不可用。

    设计：
        - 薄封装现有上传函数（run_biliup_command），保持构造参数与 main() 入口
          与旧版 Playwright 版兼容
        - 阻塞的子进程调用统一放线程池（asyncio.to_thread），不阻塞事件循环
        - 定时发布参数 publish_date 仅保留接口兼容（biliup CLI 不支持定时，
          如需定时由上层 worker 调度延迟触发）
    """

    def __init__(
        self,
        title: str,
        video_path: str,
        tags: Optional[list[str]] = None,
        publish_date: Any = 0,
        account_file: Optional[str] = None,
        description: str = "",
        tid: Optional[int] = None,
        cover_path: Optional[str] = None,
        **_: Any,
    ) -> None:
        self.title = title
        self.video_path = str(video_path)
        self.tags = [str(t) for t in (tags or [])]
        # 仅保留接口兼容：biliup CLI 不支持定时发布
        self.publish_date = publish_date
        self.account_file = account_file
        self.description = description or title
        self.tid = tid
        self.cover_path = cover_path

    async def main(self) -> None:
        """统一上传入口（sau 约定），阻塞调用放线程池执行。"""
        await asyncio.to_thread(self.upload_sync)

    def upload_sync(self) -> None:
        """同步上传：组装 biliup CLI 参数并执行，非零退出码抛错。"""
        arguments = ["upload", self.video_path]
        if self.title:
            arguments += ["--title", self.title]
        if self.description:
            arguments += ["--desc", self.description]
        if self.tags:
            arguments += ["--tag", ",".join(self.tags)]
        if self.tid is not None:
            arguments += ["--tid", str(self.tid)]
        if self.cover_path:
            arguments += ["--cover", str(self.cover_path)]

        result = run_biliup_command(arguments)
        if getattr(result, "returncode", 1) != 0:
            stderr = (getattr(result, "stderr", "") or "")[:300]
            raise RuntimeError(f"biliup 上传失败(returncode={result.returncode}): {stderr}")
