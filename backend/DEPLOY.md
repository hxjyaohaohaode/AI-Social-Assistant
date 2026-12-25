# 后端部署文档（Render）

> 本文档描述顺势而为智能体软件后端在 Render 平台的部署流程。
> 信息时效：截至 2026-07-19，基于 Render 官方文档。

---

## 一、部署架构

```
┌────────────────────────────────────────────────────┐
│  Render Web Service (Node.js runtime)              │
│  ┌──────────────────────────────────────────────┐  │
│  │  shunshi-backend (NestJS)                    │  │
│  │  - 端口: PORT 环境变量 (默认 3002)            │  │
│  │  - 全局前缀: /api                            │  │
│  │  - Swagger: /api/docs                        │  │
│  │  - helmet 安全头 + compression gzip          │  │
│  └─────────────┬────────────────────────────────┘  │
│                │                                    │
│  ┌─────────────▼─────────────┐  ┌──────────────┐   │
│  │  Render PostgreSQL        │  │  环境变量     │   │
│  │  DATABASE_URL (postgres)  │  │  JWT_SECRET  │   │
│  └───────────────────────────┘  │  ENCRYPTION_ │   │
│                                 │  FRONTEND_URL│   │
│                                 └──────────────┘   │
└────────────────────────────────────────────────────┘
              ▲
              │ HTTPS /api/*
              │
┌─────────────┴──────────────────────────────────────┐
│  Render Static Site (前端)                          │
│  https://shunshi-frontend.onrender.com              │
└─────────────────────────────────────────────────────┘
```

---

## 二、部署前准备

### 2.1 仓库要求
- 代码已推送至 GitHub/GitLab 仓库
- 仓库根目录包含 `backend/` 子目录
- `backend/package.json` 的 `engines.node` 字段为 `>=18.0.0`
- `backend/render.yaml` 已提交（Blueprint 配置）

### 2.2 本地验证
```bash
cd backend
npm install
npm run build        # 必须无 TypeScript 错误
npm run start:prod   # 本地启动验证（需先设置环境变量）
```

---

## 三、Render 部署步骤

### 3.1 通过 Blueprint 部署（推荐）

1. 登录 [Render Dashboard](https://dashboard.render.com/)
2. 点击 **New** → **Blueprint**
3. 选择仓库，Render 自动识别 `backend/render.yaml`
4. 确认服务配置后点击 **Apply**
5. Render 自动执行：
   - `npm install` 安装依赖
   - `npm run build` 编译 TypeScript
   - `npm run start:prod` 启动服务
6. 等待部署完成（首次约 3-5 分钟）

### 3.2 手动创建服务

1. **New** → **PostgreSQL** 创建数据库服务（如未在 Blueprint 中创建）
   - **Name**: `shunshi-pg`
   - **Database**: `shunshi_weizhen`
   - **User**: `shunshi_app`
   - **Plan**: `Starter`（Free Plan 不支持 PostgreSQL）
2. **New** → **Web Service**
3. 选择仓库，设置以下参数：
   - **Name**: `shunshi-backend`
   - **Runtime**: `Node`
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm run start:prod`
   - **Plan**: `Starter`（Free Plan 不支持外部 PostgreSQL，且 512MB 内存不足）
4. 在 **Environment** 中配置环境变量（见下节）
   - `DATABASE_URL` 从 `shunshi-pg` 数据库的 Connection 字符串复制
   - `REDIS_URL` 从 Render Key Value 服务的 Connection 字符串复制

---

## 四、环境变量配置

### 4.1 必填变量

| 变量名 | 说明 | 示例值 |
|--------|------|--------|
| `NODE_ENV` | 运行环境 | `production` |
| `PORT` | 服务端口（Render 自动注入） | `3002` |
| `DATABASE_URL` | PostgreSQL 连接字符串（fail-closed：缺失即启动失败） | `postgresql://user:pass@host:5432/db` |
| `REDIS_URL` | Redis 连接字符串（fail-closed：缺失即启动失败） | `redis://:pass@host:6379/0` |
| `JWT_SECRET` | JWT 签名密钥（32+ 位随机串） | 自动生成或 `openssl rand -hex 32` |
| `ENCRYPTION_KEY` | 平台账号令牌加密密钥 | `openssl rand -hex 32` |
| `FRONTEND_URL` | 前端域名（CORS 白名单） | `https://shunshi-frontend.onrender.com` |

### 4.2 可选变量

| 变量名 | 说明 | 默认行为 |
|--------|------|---------|
| `DB_LOGGING` | SQL 日志级别（`false`/`true`/`error,warn`） | `false`（生产推荐 `error,warn`） |
| `DB_SSL` | PostgreSQL SSL（`true`/`false`） | `false`（跨网络连接建议 `true`） |
| `DEEPSEEK_API_KEY` | DeepSeek API 密钥 | 留空时 AI 对话不可用 |
| `KLING_ACCESS_KEY` | 可灵 AI 凭据 | 留空时视频生成不可用 |
| `COZE_ACCESS_TOKEN` | Coze 工作流 Token | 留空时采集功能不可用 |
| `MINIO_*` | MinIO 对象存储配置 | 留空时使用本地磁盘 |

> 完整变量列表见 `backend/.env.production.example`

---

## 五、数据库初始化

### 5.1 首次部署（自动）
应用启动时 `migrationsRun: true` 自动执行所有未应用的迁移：
- 创建全部实体对应的表（用户/角色/权限/资产/内容/矩阵/分析等）
- 创建 `migrations` 表记录已应用迁移

### 5.2 Schema 同步策略
- **全环境**（开发/测试/生产）：`synchronize: false`，schema 完全由迁移文件管理
- **全环境**：`migrationsRun: true`，应用启动自动应用未执行迁移

### 5.3 生产环境迁移流程
```bash
# 1. 本地生成迁移文件（需设置 DATABASE_URL 指向开发库）
npm run migration:generate -- src/database/migrations/UpdateSchema

# 2. 提交迁移文件到仓库

# 3. 应用启动时自动执行（migrationsRun: true）
#    或在 Render Shell 中手动执行：
npm run migration:run

# 4. 回滚最后一步迁移：
npm run migration:revert
```

### 5.4 数据持久化
- PostgreSQL 数据由 Render PostgreSQL 托管（或自托管 PostgreSQL 实例）
- 数据库与后端服务解耦，服务删除不影响数据库
- **注意**：删除 Render PostgreSQL 资源会删除数据，请先备份

---

## 六、安全配置

### 6.1 已启用的安全措施
- **helmet**：设置 X-Content-Type-Options、X-Frame-Options、CSP 等安全头
- **CORS 白名单**：生产环境仅允许 `FRONTEND_URL` 指定的域名
- **JWT 认证**：全局 JwtAuthGuard，所有接口默认需要认证
- **限流**：GET 300/min、POST/PUT/DELETE 100/min
- **ValidationPipe**：whitelist + forbidNonWhitelisted，拦截非法参数

### 6.2 Swagger 文档安全
- Swagger 路径：`https://shunshi-backend.onrender.com/api/docs`
- **生产环境建议**：通过环境变量 `SWAGGER_ENABLED=false` 关闭（当前未实现）
- 当前生产环境 Swagger 仍可访问，仅作为内部调试用途

---

## 七、监控与日志

### 7.1 日志查看
- Render Dashboard → 服务 → **Logs** 标签
- 实时日志：应用启动、请求日志、错误堆栈
- 历史日志：免费 Plan 保留 7 天

### 7.2 关键日志事件
```
应用启动成功，监听端口: 3002          # 启动成功
Swagger文档: http://localhost:3002/api/docs  # Swagger 路径
已种子权限目录和预定义角色              # 首次初始化
已创建企业管理员账号: admin / admin123  # 管理员账号创建
```

---

## 八、常见问题排查

### Q1: 部署失败 - `npm run build` 报错
**原因**：TypeScript 类型错误或缺失依赖
**解决**：
```bash
# 本地复现
cd backend
npm install
npx tsc --noEmit  # 必须零错误
```

### Q2: 启动失败 - `JWT_SECRET 未配置`
**原因**：`security.config.ts` 强制要求 `JWT_SECRET` 非空
**解决**：Render Dashboard → Environment → 添加 `JWT_SECRET`（32+ 位随机串）

### Q3: 启动失败 - `ENCRYPTION_KEY 未配置`
**原因**：`security.config.ts` 强制要求 `ENCRYPTION_KEY` 非空
**解决**：Render Dashboard → Environment → 添加 `ENCRYPTION_KEY`

### Q4: 数据库错误 - `DATABASE_URL is required`
**原因**：`DATABASE_URL` 环境变量缺失或为空（fail-closed 启动失败）
**解决**：
- Render 部署：确认 `render.yaml` 中 `DATABASE_URL` 通过 `fromDatabase` 引用 PostgreSQL 服务
- 自托管：在环境变量中设置 `DATABASE_URL=postgresql://user:pass@host:5432/shunshi_weizhen`
- 本地开发：启动 docker compose postgres 服务，或在 `.env` 中配置 `DATABASE_URL`

### Q5: CORS 错误 - 前端无法访问 API
**原因**：`FRONTEND_URL` 未配置或与前端实际域名不匹配
**解决**：
- 确认 `FRONTEND_URL` 包含完整协议（`https://`）
- 确认末尾无斜杠（`https://xxx.onrender.com` 而非 `https://xxx.onrender.com/`）

### Q6: 服务休眠后首次请求超时
**原因**：Render 免费 Plan 15 分钟无请求自动休眠，唤醒需 30-50 秒
**解决**：
- 升级到 `Starter` Plan（$7/月，无休眠）
- 或使用外部监控服务（UptimeRobot）每 10 分钟 ping 一次

### Q7: BullMQ 任务不执行
**原因**：`REDIS_HOST`/`REDIS_PORT` 未配置，BullMQ 降级但不报错
**解决**：
- 添加 Render Redis 服务（Key Value 类型）
- 在环境变量中设置 `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD`（BullModule 仍读取此组变量）
- 业务 Redis（refresh 黑名单等）使用 `REDIS_URL`，缺失会启动失败

### Q8: 内存不足（OOM Killed）
**原因**：免费 Plan 限制 512MB 内存，NestJS + PostgreSQL 连接池可能不足
**解决**：
- 升级到 `Starter` Plan（512MB → 2GB）
- 或优化内存占用：减少 BullMQ 并发、关闭 Swagger、限制 TypeORM 连接池大小

---

## 九、回滚流程

### 9.1 自动回滚
Render 保留最近 5 次部署，可在 Dashboard → **Deploys** 中一键回滚。

### 9.2 数据库回滚
```bash
# 在 Render Shell 中
npm run migration:revert
```

---

## 十、参考链接

- [Render 官方文档](https://render.com/docs)
- [Render Blueprint 规范](https://render.com/docs/blueprint-spec)
- [Render 持久化磁盘](https://render.com/docs/disks)
- [Render 环境变量](https://render.com/docs/environment-variables)
- [NestJS 部署指南](https://docs.nestjs.com/deployment)
