# 后端 Dockerfile（备选部署方案）
#
# 设计意图：
#   1. 多阶段构建：builder 阶段编译 TypeScript，runner 阶段仅运行编译后产物
#   2. 使用 node:22-alpine 基础镜像（Node 22 LTS，体积小、安全）
#   3. 数据库通过 DATABASE_URL 环境变量连接外部 PostgreSQL（无本地数据卷）
#
# 破坏性变更（P0-02）：
#   - 移除 /var/data 数据卷与 DATABASE_PATH 默认值
#   - 数据库统一 PostgreSQL，由外部托管（如 Render PostgreSQL / docker-compose postgres 服务）
#   - 启动时必须设置 DATABASE_URL 与 REDIS_URL 环境变量（fail-closed）
#
# 信息时效：截至 2026-07-30，基于 Docker 官方最佳实践
# 来源：https://docs.docker.com/develop/develop-images/multistage-build/

# ---------- 构建阶段 ----------
FROM node:22-alpine AS builder
WORKDIR /app

# 仅复制 package*.json 以利用 Docker 缓存层
COPY package*.json ./
RUN npm ci

# 复制源码并编译
COPY . .
RUN npm run build

# ---------- 运行阶段 ----------
FROM node:22-alpine AS runner
WORKDIR /app

# 仅安装生产依赖（剔除 devDependencies）
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# 从 builder 阶段复制编译产物
COPY --from=builder /app/dist ./dist

# 暴露服务端口
EXPOSE 3002

# 环境变量默认值（DATABASE_URL / REDIS_URL 必须在 docker run 时显式传入）
ENV NODE_ENV=production \
    PORT=3002

# 启动命令
CMD ["npm", "run", "start:prod"]
