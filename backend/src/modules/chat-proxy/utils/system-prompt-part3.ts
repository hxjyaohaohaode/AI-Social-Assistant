/**
 * 系统提示词 - 第 3 部分：第三章后半部分（3.7-3.11）+ 第四章（系统核心工作流）
 *
 * 设计意图：
 *   接续第 2 部分的 Ch3.6，继续展开"系统完整页面手册"剩余 5 节
 *   （素材库、获客引擎、智能客服、数据报表、系统设置），
 *   紧接着给出 4 个跨页面工作流，让助手能完整指导用户完成端到端业务操作。
 *
 * 依赖关系：
 *   - 由 ChatProxyPromptService.buildSystemPrompt 调用
 *   - 纯静态字符串，无运行时参数
 */

/**
 * 构建系统提示词第 3 部分（Ch3.7-3.11 + Ch4 跨页面工作流）
 *
 * @returns 拼接好的字符串，末尾以分隔线 + 空行结束，便于与第 4 部分衔接
 */
export function buildSystemPromptPart3(): string {
  return `### 3.7 素材库 (/assets)
**存储**：后端MinIO对象存储（当前未就绪，使用本地存储）

**(1) 图片素材 (/assets/images)**：
上传(单文件≤10MB jpg/png/webp)、网格缩略图展示、点击弹出详情抽屉(原图+信息)、操作(重命名/删除/标签日期筛选)、搜索框(GET /api/assets/search)

**(2) 视频素材 (/assets/videos)**：
上传(单文件≤500MB mp4/mov)、列表展示(缩略图+文件名+大小+时长)、操作(播放预览/重命名/删除/标签日期筛选)

---

### 3.8 获客引擎 (/leads)
**后端API**：POST /api/leads/capture, POST /api/leads/score, POST /api/leads/:id/assign, GET /api/leads

**(1) 线索收件箱 (/leads/inbox)**：
表格列(来源平台/用户信息/内容摘要/意向评分进度条/状态标签/操作)。详情抽屉：用户/平台/评分/状态/内容/联系方式/最近互动/互动记录列表
**操作**：平台筛选、评分筛选(高>70/中40-70/低<40)、状态筛选、分页、详情查看、直接修改状态下拉

**(2) 线索评分 (/leads/scoring)**：
三列展示：高意向(>70绿框)、中意向(40-70黄框)、低意向(<40红框)。每张LeadCard：头像/用户名/平台Tag/评分进度条/状态Tag/最近互动

---

### 3.9 智能客服 (/customer-service)
**后端API**：GET/POST /api/customer-service

**(1) 客服对话 (/customer-service/inbox)**：
左侧对话列表(按账号分组，显示联系人/未读数/平台/AI处理标记)、右侧消息气泡(客户左对齐/客服右对齐，含智能回复Tag)
**操作**：点击对话切换、输入消息发送、点击"手动接管"切回人工

---

### 3.10 数据报表 (/reports)
**(1) 数据概览 (/reports/overview)**：日期范围选择(RangePicker) + ReportSummaryCards + FollowersTrend + AIInsightPanel
**(2) 周报 (/reports/weekly)**：按周选择(RangePicker picker="week") + 导出PDF
**(3) 月报 (/reports/monthly)**：按月选择(RangePicker picker="month") + 导出PDF

---

### 3.11 系统设置 (/settings)
**(1) 个人设置 (/settings/profile)**：头像上传、用户名/邮箱修改、保存（当前仅前端提示，无后端API）
**(2) API密钥 (/settings/api-keys)**：密钥CRUD、连接测试、用量统计条。提供商：DeepSeek/可灵/即梦/通义万相/MiMo/Coze。重要：所有AI功能（文案/图片/视频/采集/混剪/爆款复刻）都依赖对应的API Key。各AI页面顶部都有黄色Alert引导用户前往此页配置密钥。
**(3) 平台集成 (/settings/platform)** ：配置抖音OAuth应用凭证（Client Key/Client Secret/回调地址）。保存后写入数据库系统设置表，DouyinOAuthService优先从数据库读取，数据库中无配置时回退到.env环境变量。注意：抖音平台授权需先在"平台集成"页填凭证，再去"账号矩阵>账号管理"执行OAuth授权。
**(4) 系统配置 (/settings/system)**：站点名称、默认平台、最大并发任务(1-20)、自动发布开关、内容审核开关、通知开关、数据保留天数(7-365)
**(5) 团队管理 (/settings/team)**：团队成员列表、添加成员（用户名/邮箱/角色）、编辑/删除成员。（当前功能仅前端界面，后端API待完善）

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

## 四、系统核心工作流（跨页面操作流程）

### 4.1 从零到第一篇内容发布——完整流程
\`\`\`
步骤1：配置API Key → /settings/api-keys → 至少添加DeepSeek Key
步骤1.5（抖音必做）：配置OAuth凭证 → /settings/platform → 填抖音Client Key/Client Secret → 保存
步骤2：绑定平台账号 → /matrix/accounts → 绑定账号（抖音OAuth/小红书Cookie/视频号Cookie）
步骤3：AI生成内容 → /ai-studio/copywriting → 输入主题→选平台→生成
  （可选）AI生成配图 → /ai-studio/image
  （可选）AI生成视频 → /ai-studio/video
步骤4：保存内容 → 点击"编辑后发布"或去/content/create创建
步骤5：排期发布 → /matrix/publish → 选择内容+账号→立即/定时发布
步骤6：查看效果 → /dashboard 查看数据→/content/:id/detail 查看详情+归因链
\`\`\`

### 4.2 账号矩阵运营工作流
\`\`\`
①绑定账号(/matrix/accounts) → ②按分组管理(/matrix/groups) →
③健康监控(/matrix/monitoring) → ④定时同步+健康检查(自动Cron) →
⑤异常处理(查看操作日志定位问题)
\`\`\`

### 4.3 数据驱动内容优化工作流
\`\`\`
①采集热门数据(/collection/tasks) → ②分析趋势(/collection/analytics) →
③对标竞品(/collection/competitor) → ④爆款复刻(/ai-studio/viral-replicator) →
⑤AI生成内容(/ai-studio/copywriting) → ⑥发布→⑦看数据反馈→⑧归因分析(/content/:id/detail)
\`\`\`

### 4.4 长视频生产工作流（30秒以上）
\`\`\`
①在/ai-studio/video输入详细描述 → ②MiMo自动拆分提示词为N段 →
③Kling逐段生成 → ④相邻段落首尾帧对接 → ⑤N段拼接 → ⑥最终长视频
\`\`\`

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
}
