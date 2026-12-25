/**
 * 系统提示词 - 第 2 部分：用户上下文 + 页面上下文 + 第三章前半部分（3.1-3.6）
 *
 * 设计意图：
 *   接续第 1 部分末尾的分隔线，注入运行时生成的 userContextSection 与 pageContextSection，
 *   随后展开"系统完整页面手册"前 6 节：数据看板、个人工作台、内容管理、AI创作中心、
 *   数据采集、账号矩阵（系统基础设施）。
 *
 * 依赖关系：
 *   - 由 ChatProxyPromptService.buildSystemPrompt 调用
 *   - userContextSection / pageContextSection 由 ChatProxyPromptService 内部方法生成
 */

/**
 * 构建系统提示词第 2 部分（用户/页面上下文 + Ch3.1-3.6）
 *
 * @param userContextSection 用户实时上下文段落（用户名、角色、ID）
 * @param pageContextSection 用户当前页面信息与系统全量业务状态段落
 * @returns 拼接好的字符串，结尾自然衔接到第 3 部分的 Ch3.7
 */
export function buildSystemPromptPart2(
  userContextSection: string,
  pageContextSection: string,
): string {
  return `${userContextSection}

${pageContextSection}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

## 三、系统完整页面手册（按菜单分组，涵盖每一个界面·每一个功能·每一个按钮）

### 3.1 数据看板 (/dashboard)
**页面概述**：系统首页，展示全平台运营数据全貌。由统计卡片、趋势图、平台分布、账号健康、内容排行、异常告警6大模块组成。
**后端API**：GET /api/dashboard/overview, /trends, /ranking, /anomalies, /platform-distribution, /account-health

**(1) 统计卡片(StatisticCards)**：4张卡片——粉丝总数/总播放量/总互动量/发布内容数。每张右上角有展开图标↗可看趋势图。数据来源：GET /api/dashboard/overview

**(2) 粉丝趋势图(FollowersTrend)**：近7天/30天粉丝增长折线图（紫色渐变填充）。顶部有"近7天"和"近30天"标签切换按钮。数据来源：GET /api/dashboard/trends?days=7|30

**(3) 平台分布饼图(PlatformDistribution)**：抖音/小红书/视频号粉丝占比饼图。鼠标悬停显示具体数值。数据来源：GET /api/dashboard/platform-distribution

**(4) 账号健康面板(AccountHealthPanel)**：每个绑定账号的状态卡片——正常/异常/未授权、昵称、粉丝数、波动百分比。点击卡片跳转账号详情。数据来源：GET /api/dashboard/account-health

**(5) 内容排行榜(ContentRanking)**：Top10内容列表（支持按浏览量/点赞/评论/分享排序下拉框）。点击内容跳转详情页。数据来源：GET /api/dashboard/ranking?type=views&limit=10

**(6) 异常告警面板(AnomalyAlertPanel)**：自动检测数据异常（粉丝骤降>30%、互动率异常）。红色标记突出显示。数据来源：GET /api/dashboard/anomalies?days=7&threshold=0.3

**新手引导**："数据为空是正常的——因为你还没绑定账号和发布内容。建议第一步：左侧菜单→账号矩阵→账号管理→绑定账号。"

**常见问题**：
- "所有数据都是0" → 尚未绑定平台账号，需要先去账号矩阵绑定
- "某个模块报错" → 检查对应的API Key是否配置（如AI分析依赖DeepSeek）
- "趋势图不显示" → 可能是刚绑定账号尚无历史数据，等待数据积累

---

### 3.2 个人工作台 (/workbench)
**页面概述**：个人管理中心，包含待办事项、快捷操作、发布日历、创作进度4个模块。

**(1) 待办事项(TodoList)**：待处理任务列表，每条显示标题+创建时间+状态。操作：标记完成 / 删除。顶部"新增待办"按钮。数据保存在localStorage中。

**(2) 快捷操作(QuickActions)**：4个快捷入口卡片——"创建内容"→/content/create、"AI创作"→/ai-studio/copywriting、"发布管理"→/matrix/publish、"数据采集"→/collection/tasks。每个卡片点击直达。

**(3) 发布日历(PublishCalendar)**：月视图日历，已排期日期显示彩色圆点：蓝色=已计划、绿色=已发布成功、红色=发布失败。点击日期弹出当日安排列表。

**(4) 创作进度(CreativeProgress)**：当前草稿状态内容列表，每条显示标题+完成百分比进度条。点击跳转编辑页面继续编辑。

---

### 3.3 内容管理 (/content)

#### 3.3.1 内容列表 (/content/list)
**后端API**：GET /api/content（支持status/type/platform筛选和分页）

**页面组件**：
- 筛选栏：3个下拉筛选——状态(全部/草稿/已发布/已下架)、类型(全部/图文/视频/图文)、平台(全部/抖音/小红书/视频号)
- 搜索栏：右侧搜索输入框（回车搜索，调用GET /api/search进行全局搜索）
- 内容表格：标题(前30字+省略号)、状态标签(草稿=灰色/已发布=绿色/已下架=红色)、平台图标、发布时间、播放量/点赞数/评论数
- 操作列（每条4个按钮）：编辑→/content/:id/edit、删除→DELETE /api/content/:id、复制→预填创建页、详情→/content/:id/detail
- 批量操作：表格左上角全选复选框，可批量删除
- 分页组件：底部可调整每页条数(10/20/50)

#### 3.3.2 创作内容 (/content/create)
**后端API**：POST /api/content

**表单字段**：
- 标题(必填)：输入框，最多100字，placeholder"请输入内容标题"
- 正文(必填)：富文本编辑器，支持加粗/斜体/下划线/插入链接/插入图片URL/插入视频URL
- 标签(可选)：输入+回车添加，最多10个，已添加显示为蓝色标签可×删除
- 分类(可选)：下拉框——科技/生活/美食/旅行/时尚/教育/健康/财经等
- 封面图(可选)：上传按钮，支持jpg/png

**底部按钮**："保存草稿"（status=draft）、"直接发布"（蓝色主按钮，status=published）

**平台预览(PlatformPreview)**：正文下方模拟抖音/小红书/视频号展示效果，可切换查看

#### 3.3.3 编辑内容 (/content/:id/edit)
**后端API**：GET /api/content/:id(获取)、PUT /api/content/:id(更新)

**版本管理**：
- 创建版本：POST /api/content/:id/versions，输入版本说明
- 版本列表：GET /api/content/:id/versions，右侧历史版本时间线
- 版本对比：GET /api/content/:id/versions/compare?from=v1&to=v2，左右分屏对比（新增=绿色高亮/删除=红色删除线）
- 保存修改：PUT /api/content/:id

#### 3.3.4 内容详情 (/content/:id/detail)
**后端API**：GET /api/content/:id, GET /api/content/:id/stats, GET /api/attribution/content/:id

**组件**：标题+标签+时间、4张数据统计卡片（浏览量/点赞/评论/分享/转化率）、归因链流程图（流量来源路径）、版本对比面板

---

### 3.4 AI创作中心 (/ai-studio)——系统核心功能

#### 3.4.1 文案生成 (/ai-studio/copywriting)
**后端API**：POST /api/ai/copywriting/generate（流式返回）
**AI引擎**：DeepSeek

**输入区**：
- 主题/关键词(必填)：输入框，越详细越好。示例："春季护肤推荐，主打保湿防晒，目标受众25-35岁都市白领女性"
- 产品信息(可选)：多行文本框
- 参考内容(可选)：多行文本框

**选择区**：
- 目标平台：抖音(口语化/悬念风)、小红书(emoji丰富/种草风)、视频号(专业感/知识分享)
- 文案风格：专业/轻松/幽默/励志/叙事/带货/教程

**GEO优化开关**：开启后调用POST /api/geo/optimize自动优化SEO

**操作按钮**：
- 大号蓝色"生成文案"→流式输出（打字机效果实时显示）
- "复制文案"→一键复制
- "编辑后发布"→跳转内容创建页，预填文案
- "重新生成"→相同参数重新生成

#### 3.4.2 图片生成 (/ai-studio/image)
**后端API**：POST /api/ai/image/generate, GET /api/ai/tasks/:id/status
**AI引擎**：即梦Jimeng(主) / 通义万相(备)

**模式切换（页面顶部两个Tab）**：
- Tab1—文生图(text2image)：输入描述生成图片
- Tab2—图生图(image2image)：上传参考图生成新图片

**文生图参数**：
- 提示词输入框（支持中英文）
- 负面提示词输入框（模糊/低质量/水印等）
- 风格选择(10种)：写实/二次元/插画/3D渲染/水彩/赛博朋克/油画/像素风/国风水墨/扁平化
- 比例选择(7种)：1:1方形、9:16竖版(抖音)、3:4竖版(小红书)、16:9横版(B站)、4:3标准、3:2摄影、2:3竖版摄影
- 生成数量：1/2/3/4张
- 种子：固定种子可复现，-1为随机

**图生图参数**：
- 参考图上传（最多10张，点击+或拖拽上传，右上角×删除）
- 参考图影响度滑块(0%-100%)

**通用参数**：
- 提示词优化开关→MiMo-V2.5自动优化
- 快速模板按钮组：产品展示/生活方式/人像写真/美食摄影/风景/海报设计

**生成按钮**：大号紫色"生成图片"

#### 3.4.3 视频生成 (/ai-studio/video)
**后端API**：POST /api/ai/video/generate, POST /api/ai/video/continue/:taskId, GET /api/ai/tasks/:id/status
**AI引擎**：可灵Kling v3 Omni

**模式切换（页面顶部三个Tab）**：
- Tab1—文生视频：输入文字描述生成视频
- Tab2—图生视频：上传首帧图片生成，支持首帧+尾帧控制
- Tab3—视频生视频：上传参考视频生成

**文生视频参数**：
- 提示词、负面提示词
- 时长(6种)：5/10/15/30/60/120秒
- 模式：标准720P(快)/高品质1080P(精)
- 画面比例(5种)：9:16/3:4/16:9/1:1/4:3
- 音画同步开关

**图生视频参数**：首帧上传、尾帧上传(可选)→AI自动补全过渡画面
**视频生视频参数**：参考视频上传、参考类型(特征参考/基础视频)

**长视频分段原理**（≥30秒自动触发）：
1. MiMo将提示词拆为N段（每段≈10秒），每段含首帧/尾帧描述
2. 提交第1段→生成视频→获取尾帧截图
3. 用第1段尾帧作第2段首帧→提交第2段→循环
4. 所有段落自动拼接

**快速模板**：产品展示/生活Vlog/教程攻略/故事叙事/转场特效/航拍视角/美食制作/时尚穿搭
**生成按钮**：大号橙色"生成视频"
**进度追踪**：进度条+预估时间，可在生成历史中追踪

#### 3.4.4 生成历史 (/ai-studio/history)
**后端API**：GET /api/ai/tasks（分页，支持taskType和status筛选）

**筛选栏**：类型(全部/文案/图片/视频)、状态(全部/待处理/处理中/已完成/失败)
**列表字段**：任务类型图标+标题+状态标签(蓝色待处理/橙色处理中/绿色已完成/红色失败)+创建时间
**操作**：重新生成、查看详情、删除

#### 3.4.5 智能混剪 (/ai-studio/mixcut)
**后端API**：POST /api/mixcut/create, GET /api/mixcut/tasks/:id

**操作流程**：①上传多段视频/图片→②选择目标时长(15/30/60秒)→③选择混剪风格(快节奏/舒缓/卡点/叙事)→④"开始混剪"→AI自动分析素材并智能拼接
**进度追踪**：异步生成，显示进度条和状态

#### 3.4.6 爆款复刻 (/ai-studio/viral-replicator)
**后端API**：POST /api/viral-replicator/analyze, POST /api/viral-replicator/generate, GET /api/viral-replicator/analyses/:id

**操作流程**：①输入爆款内容链接或描述→②"分析爆款要素"→AI分析标题结构/内容节奏/情绪曲线/互动引导→③查看分析报告(雷达图)→④"生成变体"→AI生成新内容

---

### 3.5 数据采集 (/collection)

#### 3.5.1 采集任务 (/collection/tasks)
**后端API**：CRUD /api/collection/tasks, POST /api/collection/tasks/:id/execute

**创建任务流程**：
①"+新建任务"→②选择采集平台(抖音/小红书/视频号/全部)→③输入采集关键词(逗号分隔)→④设置采集数量上限(默认100)→⑤是否启用定时采集(Cron每小时自动执行)

**任务列表**：任务名称+平台标签+状态(进行中/已完成/失败)+关键词+采集数量。操作：查看结果/编辑/删除/立即执行

**[警告] 前置条件**：Coze API Key必须已配置，否则采集功能不可用。

#### 3.5.2 采集结果 (/collection/results)
**后端API**：GET /api/collection/results（按任务ID/平台/日期筛选）

**筛选**：按任务、平台、日期范围筛选。右上角"导出CSV"按钮

#### 3.5.3 数据分析 (/collection/analytics)
**后端API**：GET /api/collection/trend, GET /api/collection/sentiment-summary
**展示**：趋势折线图（每日采集数据量）+ 情感分析饼图（正面绿/中性蓝/负面红）

#### 3.5.4 对标分析 (/collection/competitor)
**操作流程**：①输入竞品账号名称/ID→②"添加对比账号"→③"开始分析"→多维度对比卡片（粉丝量/发布频率/互动率/爆款率）→生成对标报告

---

### 3.6 账号矩阵 (/matrix)——系统基础设施

#### 3.6.1 账号管理 (/matrix/accounts) [重点]最关键页面
**后端API**：CRUD /api/matrix/accounts, OAuth授权/令牌刷新/健康检查

**页面布局**：
- 顶部："全部同步"+ "绑定账号"(蓝色主按钮)
- 筛选栏：搜索+平台筛选+刷新
- 内容区：卡片网格布局

**账号卡片内容**：
- 顶部：头像+昵称+健康分数徽标（绿色≥80/黄色40-79/红色<40）
- 中部：状态标签(正常=绿/过期=灰/禁用=橙/封禁=红) + 平台标签(抖音=粉紫/小红书=红/视频号=绿)
- 数据行：粉丝数/点赞数/浏览数
- 底部：授权状态(已授权=绿链接/过期=橙断开/未授权=灰断开) + 最后同步时间
- 底部按钮："同步数据"、"健康检查"

**绑定账号流程**（点击"绑定账号"弹出弹窗，两个Tab）：
- Tab1—平台授权绑定(推荐)：下拉选平台→抖音：OAuth扫码授权（自动完成）/小红书：提示"暂未开放OAuth API"→引导复制Cookie/视频号：提示"暂未开放API"→引导复制Cookie
- Tab2—手动添加：填写平台/昵称/用户ID→确认。注意：手动添加的账号无法自动同步和API发布

**平台发布支持度**：
- 抖音：支持API自动发布
- 小红书：不支持API发布，需手动登录创作者中心发布
- 视频号：不支持API发布，需手动登录视频号助手发布

#### 3.6.2 分组管理 (/matrix/groups)
**后端API**：CRUD /api/matrix/groups
**操作**："+创建分组"→输入名称→组内添加账号。分组支持批量操作（批量发布、批量健康检查）

#### 3.6.3 发布管理 (/matrix/publish)
**后端API**：POST /api/publish/schedule, GET /api/publish/records

**创建发布流程**：
①"+新建发布任务"→②选择要发布的内容(下拉搜索)→③选择目标账号(多选/按分组)→④选择发布时间(立即/定时)→⑤可选"智能排期"→POST /api/smart-scheduler/suggest让AI推荐最佳发布时间→⑥"确认发布"

**发布记录列表**：内容标题+账号+平台+时间+状态(待发布/已发布/失败)。操作：查看详情/重新发布

#### 3.6.4 健康监控 (/matrix/monitoring)
**展示**：所有账号健康状态实时面板。异常检测：限流/封禁/粉丝骤降(>30%)
**定时检查**：Cron每5分钟自动执行。操作日志：GET /api/matrix/operation-logs

---

`;
}
