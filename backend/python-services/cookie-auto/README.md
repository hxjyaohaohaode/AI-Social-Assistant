# Cookie 自动化子系统

## 定位

OAuth 主链路的"数据校准 / 降级补位通道"。**不是常态化并行链路**，仅在以下场景启用：

1. OAuth 数据与平台实际数据对不上时，用 Cookie 拉真实数据校准
2. OAuth 发布失败 / 不支持时，用 Cookie 登录发布视频
3. OAuth 能力边界外的操作，用 Cookie 补位

## 集成方式

- 主项目 NestJS 通过 `child_process.spawn` 调 Python CLI
- 共享主项目 PostgreSQL（统一数据层）
- 共享主项目 Redis（BullMQ 队列）
- 部署在 render（与主项目同环境，同 render 多 Docker）
- mTLS 双向证书认证内部 API
- HMAC + 时间戳 + Nonce 签名 Webhook

## 目录结构

```
cookie-auto/
├── core/                  # 核心基础设施
│   ├── config.py          # 配置（5min 从 DB 刷新）
│   ├── db.py              # 共享 PG 的 SQLAlchemy session
│   ├── redis_client.py    # 复用主项目 Redis
│   ├── logger.py          # 结构化日志（写入主项目 audit_logs）
│   ├── chromium.py        # 轻量 chromium-headless-shell 管理
│   └── mtls.py            # mTLS 双向证书
├── uploaders/             # 复用 social-auto-upload
│   ├── base_uploader.py
│   ├── cookie_pool.py     # Cookie 池（实时检测+轮换+降级）
│   └── {platform}/        # 各平台上传器
├── crawlers/              # 复用 MediaCrawler（仅参考架构）
│   ├── base_crawler.py
│   └── {platform}/
├── workers/               # 任务 Worker
│   ├── publish_worker.py
│   ├── crawl_worker.py
│   ├── calibrate_worker.py    # 数据校准 Worker（核心）
│   ├── monitor_worker.py
│   ├── sentiment_worker.py
│   ├── cookie_health_worker.py
│   └── scheduler.py       # APScheduler 定时任务
├── api/                   # FastAPI（前端手动触发 + Webhook）
│   ├── main.py
│   └── routes/
├── cli/                   # child_process 调用入口
│   ├── publish.py
│   ├── crawl.py
│   ├── calibrate.py
│   ├── cookie_check.py
│   └── cookie_login.py
└── tests/
```

## 核心场景

### 场景1: 数据校准（高频）

```
OAuth 拉取数据 → 写 data_snapshots (source=oauth)
  ↓ (发布后24h内每小时)
Cookie 校准 → 写 data_snapshots (source=cookie)
  ↓
差异 > 20% → 阈值告警 → 推送主项目
  ↓
前端展示最新快照（仅展示最新）
```

### 场景2: 发布降级（同步）

```
发布任务 → 检查能力边界配置
  ↓
OAuth 支持 → 调 OAuth API → 失败？→ 同步降级 Cookie（180s 超时）
  ↓
OAuth 不支持 → 直接走 Cookie
  ↓
记录 degradation_events 表
```

### 场景3: 能力边界外补位

```
竞品数据 → OAuth 仅能拉自己账号 → 直接走 Cookie 爬取
评论原文 → OAuth 不返回 → 走 Cookie 爬取
```

## License 说明

- social-auto-upload: MIT（可商用）
- MediaCrawler: NON-COMMERCIAL LEARNING LICENSE 1.1（仅参考架构，代码重写）
- 本子系统: 内部使用不对外发布
