# Cookie 自动化子系统 Dockerfile
#
# 设计意图：
#   - 基于 python:3.11-slim 减小镜像体积
#   - 安装 chromium-headless-shell（轻量级，约 100MB，比完整 chromium 小 3 倍）
#   - 适配 Render 512MB 内存约束：
#       * Chromium 启动参数禁用/dev/shm使用，避免共享内存不足崩溃
#       * Python 进程设置内存软限制
#   - 非 root 用户 appuser 运行（安全，D1）
#   - 端口读 $PORT 回退 8100（D1，适配 Render 动态端口）
#   - mTLS：production 下 MTLS_CERT_PATH/MTLS_KEY_PATH/MTLS_CA_PATH 三证必须
#     挂载齐备，否则启动即失败（A4 fail-closed）；开发环境纯 HTTP
#
# 信息时效: 截至 2026-08-22

# ---------- Stage 1: Builder ----------
FROM python:3.11-slim AS builder

# 设置 Python 不写入 .pyc + 不缓冲输出
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /build

# 安装构建依赖（playwright 需要下载 chromium）
RUN apt-get update && apt-get install -y --no-install-recommends \
        curl \
        wget \
        ca-certificates \
        fonts-liberation \
        libnss3 \
        libxss1 \
        libasound2 \
        libgbm1 \
        libxshmfence1 \
        libxcomposite1 \
        libxrandr2 \
        libdrm2 \
        libxkbcommon0 \
        libgtk-3-0 \
        libgbm-dev \
        && rm -rf /var/lib/apt/lists/*

# 先复制依赖文件，利用 Docker 层缓存
COPY requirements.txt .

# 安装 Python 依赖到 /install（便于多阶段复制）
RUN pip install --prefix=/install -r requirements.txt

# ---------- Stage 2: Runtime ----------
FROM python:3.11-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    # Chromium 轻量化配置
    CHROMIUM_FLAGS="--no-sandbox --disable-dev-shm-usage --disable-gpu --disable-software-rasterizer --memory-pressure-off --single-process"

WORKDIR /app

# 复制 Python 依赖
COPY --from=builder /install /usr/local

# 安装运行时依赖（Chromium 运行需要的共享库）
RUN apt-get update && apt-get install -y --no-install-recommends \
        # Chromium 运行依赖
        libnss3 \
        libxss1 \
        libasound2 \
        libgbm1 \
        libxshmfence1 \
        libxcomposite1 \
        libxrandr2 \
        libdrm2 \
        libxkbcommon0 \
        libgtk-3-0 \
        # 中文字体（小红书/抖音页面中文渲染）
        fonts-noto-cjk-extra \
        fonts-noto-color-emoji \
        # 工具
        ca-certificates \
        tini \
        && rm -rf /var/lib/apt/lists/* \
        && apt-get clean

# 下载 chromium-headless-shell（轻量级，约 100MB）
# 官方源：https://www.googleapis.com/chromiumheadlessshell/
# 说明（D1）：保持 wget 原校验方式 —— 不使用 --no-check-certificate，
# 由 ca-certificates 提供的 CA 链完成 HTTPS 证书校验；下载失败直接构建失败。
ARG CHROMIUM_VERSION=120.0.6099.109
RUN mkdir -p /opt/chromium && \
    wget -q "https://www.googleapis.com/chromiumheadlessshell/linux/Linux_x64/headless-shell-${CHROMIUM_VERSION}.zip" -O /tmp/chromium.zip && \
    apt-get update && apt-get install -y --no-install-recommends unzip && \
    unzip -q /tmp/chromium.zip -d /opt/chromium && \
    rm /tmp/chromium.zip && \
    apt-get purge -y unzip && apt-get autoremove -y && rm -rf /var/lib/apt/lists/* && \
    ln -s /opt/chromium/headless_shell /usr/local/bin/chromium-headless-shell && \
    chmod +x /usr/local/bin/chromium-headless-shell

# C11：对齐 core/config.py 的 CHROMIUM_PATH 默认值 /usr/local/bin/chromium
RUN ln -s /opt/chromium/headless_shell /usr/local/bin/chromium

# 创建非 root 用户 appuser（D1）并授权 /app
RUN groupadd -r appuser && useradd -r -g appuser -d /app -s /sbin/nologin appuser

# 复制应用代码
COPY --chown=appuser:appuser . /app/

# 创建数据目录
RUN mkdir -p /app/data/cookies /app/logs && chown -R appuser:appuser /app/data /app/logs

USER appuser

EXPOSE 8100

# 健康检查（Render 探针）：端口跟随 $PORT 回退 8100
# 说明：urlopen 失败抛未处理异常时 python 自身以非零码退出，无需额外 exit 处理
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen('http://localhost:' + os.environ.get('PORT', '8100') + '/health', timeout=3)"]

# 使用 tini 作为 init 进程（正确处理信号 + 回收僵尸进程）
ENTRYPOINT ["/usr/bin/tini", "--"]

# 启动 FastAPI（D1：uvicorn 端口读 $PORT 回退 8100；
# 通过 python -m api.main 启动以获得 A4 的 production mTLS 强制校验逻辑；
# workers=1 避免多进程内存翻倍，Chromium 由 worker 内部按需启动）
CMD ["sh", "-c", "export COOKIE_AUTO_PORT=\"${PORT:-8100}\" && exec python -m api.main"]
