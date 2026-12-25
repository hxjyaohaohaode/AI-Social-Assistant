# 部署指南 — 顺势而为智能体软件

> 2026-08-22 全量重写：与代码现状对齐。历史版本按 SQLite/Static Site/固定账号的旧架构撰写，已整体作废。

## 一、系统架构与端口矩阵（唯一事实源）

| 服务 | 技术栈 | 监听端口 | 说明 |
|---|---|---|---|
| backend | NestJS 11 | **3002** | `main.ts` 默认；Render 注入 `PORT=8080` 覆盖 |
| frontend | Umi Max (React) | 构建静态产物 | 本地 dev 由 umi 托管并代理 `/api` → localhost:3002 |
| cookie-auto | FastAPI + Playwright | **8100**（容器读 `$PORT` 回退） | Dockerfile 固定；本地可经 `COOKIE_AUTO_BASE_URL` 指向 |
| xhs-mcp | 小红书 MCP | **18060** | 外部服务，Blueprint 暂未编排 |
| postgres | PostgreSQL ≥16 | 5432 | 唯一数据库（SQLite 已废弃） |
| redis | Redis 7 | 6379 | BullMQ 要求 `maxmemory-policy=noeviction` |

**端口统一声明**：3001 已全仓废弃。若任何文档/脚本出现 3001 即为漂移，请修正。

## 二、Render 生产部署（唯一 Blueprint）

- **唯一权威文件：根目录 `render.yaml`**（frontend/render.yaml 已删除，不得复活双 Blueprint）。
- 服务拓扑：`shunshi-postgres`(basic-256mb) + `shunshi-redis`(keyvalue/noeviction) + `shunshi-backend`(web/docker) + `shunshi-cookie-auto`(pserv/docker) + `shunshi-frontend`(web/docker)。
- 后端健康检查：`GET /api/health`（生产无 Swagger，勿用 /api/docs 探活）。
- cookie-auto 健康检查：`GET /health/ready`。
- 必填环境变量（Dashboard 配置，`sync:false` 项）：
  - `BOOTSTRAP_SUPER_ADMIN_EMAIL` / `BOOTSTRAP_SUPER_ADMIN_PASSWORD`
    （密码策略：≥12 位且含大小写+数字+符号；缺失时生产启动失败）
  - `OSS_ACCESS_KEY_ID/SECRET/BUCKET/REGION/ENDPOINT`（使用智能素材库 OSS 上传时必填；纯 MinIO 场景可不配——缺省不阻断启动，调用时报明确错误）
- 密钥类（JWT_SECRET/JWT_REFRESH_SECRET/ENCRYPTION_KEY/OAUTH_STATE_SECRET/CUSTOMER_SERVICE_WEBHOOK_SECRET/COOKIE_AUTO_INTERNAL_TOKEN/COOKIE_AUTO_WEBHOOK_SECRET）均由 Blueprint `generateValue: true` 自动生成。
- 迁移：部署前执行 preDeployCommand `npm run migration:run:prod`。

## 三、本地开发快速开始

```powershell
# 1) 基础设施（或使用本机原生 PostgreSQL 18 + 任意 Redis）
docker compose up -d postgres redis   # postgres/postgres@localhost:5432/shunshi_weizhen

# 2) 后端
cd backend
copy .env.example .env                # 至少补齐 JWT_SECRET(≥32)/JWT_REFRESH_SECRET(≥32)/ENCRYPTION_KEY(≥32)
npm ci
npm run start:dev                     # http://localhost:3002/api/health

# 3) 超管引导（首启自动创建；密码写入 .env 的 BOOTSTRAP_SUPER_ADMIN_*）
#    注意：值中避免 '#' 字符（dotenv 行内注释截断）

# 4) 前端
cd ../frontend
npm ci
npm run dev                           # http://localhost:8000 或 .umirc.ts 配置端口
```

### 登录账号说明（重要）

系统**不存在**任何固定预置账号（历史上的 admin/admin123、yanshi/yanshi123 已移除）。
超管由 `BOOTSTRAP_SUPER_ADMIN_*` 环境变量在首次启动时引导创建（bcrypt-12 存储，日志仅输出邮箱）。

## 四、cookie-auto Python 服务

```powershell
cd backend/python-services/cookie-auto
python -m venv .venv; .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
# 必须：COOKIE_AUTO_INTERNAL_TOKEN(≥32B) 与后端一致；生产另需 COOKIE_ENCRYPTION_KEY(≥32B)
uvicorn api.main:app --host 0.0.0.0 --port 8100
```

安全基线：token 缺失拒绝启动；production 下 mTLS 证书缺失拒绝启动；Cookie 凭据 AES-256-GCM 加密落库。

## 五、TLS / nginx

- 根 `nginx/default.conf`：80 强制跳 443；证书路径 `/etc/nginx/ssl/{cert,key}.pem`。
- 本地自签：`scripts/gen-mtls-certs.ps1` 生成后将 cert.pem/key.pem 复制到挂载目录。
- 上传上限 100m；认证接口 limit_req 10r/s。

## 六、CI 门禁

`.github/workflows/ci.yml`：lint + 单测（backend/frontend/python 三线）+ 迁移往返断言 + OpenAPI diff + BOM/baseURL 断言 + 三镜像构建。合并前必须全绿。

## 七、常见坑位速查

| 症状 | 原因 |
|---|---|
| 启动报 OSS configuration required | 仅警告不再阻断；若需 OSS 功能请补 OSS_* 变量 |
| ENCRYPTION_KEY must be >=32 bytes | .env 密钥长度不足，用 `openssl rand -base64 48` 重生成 |
| 登录 400 空响应体 | LoginDto 用 `username` 字段而非 email |
| bootstrap password rejected | 密码 <12 位或含 `#`（dotenv 截断），换用其他符号 |
| Redis 启动告警 noeviction | compose 已改 noeviction；旧容器需 `docker compose up -d --force-recreate redis` |
