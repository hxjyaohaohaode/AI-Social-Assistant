# 与 CI 使用相同版本的 Python。Chromium 和运行库由同一 Debian 仓库提供。
FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    CHROMIUM_PATH=/usr/bin/chromium-headless-shell

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
        chromium-headless-shell fonts-noto-cjk fonts-noto-color-emoji tini \
    && rm -rf /var/lib/apt/lists/* \
    && ln -s "$CHROMIUM_PATH" /usr/local/bin/chromium \
    && "$CHROMIUM_PATH" --version

COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip pip install -r requirements.txt && pip check

RUN groupadd -r appuser && useradd -r -g appuser -d /app -s /sbin/nologin appuser \
    && mkdir -p /app/data/cookies /app/logs /app/.cache /app/.social-auto-upload \
    && chown -R appuser:appuser /app/data /app/logs /app/.cache /app/.social-auto-upload
COPY . /app/
# 上传器在包内查找 logs 和 cookies，仅把运行数据目录映射给非特权用户。
RUN ln -s /app/logs /app/libs/sau/logs \
    && ln -s /app/data/cookies /app/libs/sau/cookies
USER appuser
EXPOSE 8100
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen('http://localhost:' + os.environ.get('PORT', '8100') + '/health', timeout=3)"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "-c", "export COOKIE_AUTO_PORT=\"${PORT:-8100}\" && exec python -m api.main"]
