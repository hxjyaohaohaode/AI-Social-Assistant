# 前端 Dockerfile（多阶段构建：编译 + Nginx 服务）
#
# 设计意图：
#   1. Stage 1 (builder)：使用 Node 18 alpine 编译 Umi Max 前端
#   2. Stage 2 (runner)：使用 nginx alpine 服务静态资源
#   3. 最终镜像体积 < 50MB，启动时间 < 2 秒
#
# 信息时效：截至 2026-07-19，基于 Docker 官方最佳实践
# 构建命令：docker build -t shunshi-frontend .
# 运行命令：docker run -p 8000:80 shunshi-frontend

# ───────── Stage 1: Builder ─────────
FROM node:18-alpine AS builder

# 设置工作目录
WORKDIR /app

# 启用 pnpm（如使用 npm 可注释下一行）
# RUN corepack enable

# 先复制 package.json 与 lockfile，利用 Docker 层缓存
COPY package.json package-lock.json* ./

# 安装依赖（使用 npm ci 保证可重现构建）
RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund

# 复制源代码
COPY . .

# 设置构建期环境变量（API 地址由 docker-compose 注入）
# 默认值指向容器网络内的 backend 服务
ARG API_BASE_URL=/api
ENV API_BASE_URL=${API_BASE_URL}
ENV NODE_ENV=production

# 构建生产产物
RUN npm run build

# ───────── Stage 2: Runner ─────────
FROM nginx:1.27-alpine AS runner

# 官方 Nginx 镜像会在启动时对 templates 目录执行 envsubst，使同一镜像可
# 在 Render 私网、本地 Compose 与自建环境复用，而不把后端地址烘焙进镜像。
COPY nginx.conf /etc/nginx/templates/default.conf.template
ENV BACKEND_UPSTREAM=host.docker.internal:3002

# 复制构建产物到 nginx 静态目录
COPY --from=builder /app/dist /usr/share/nginx/html

# 暴露端口
EXPOSE 80

# 健康检查（每 30 秒检查一次 nginx 是否响应）
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=10s \
    CMD wget --spider -q http://localhost/ || exit 1

# 启动 nginx（前台运行）
CMD ["nginx", "-g", "daemon off;"]
