import type { NormalizedContext } from '../services/chat-proxy-prompt.service';

/**
 * 用户当前页面信息 + 系统全量业务状态段落构建器
 *
 * 设计意图：
 *   原 ChatProxyPromptService.buildPageContextSection 方法承担了 100+ 行的字符串拼接逻辑，
 *   将其从 PromptService 中拆出为独立 util 函数，使 PromptService 单文件行数控制在 300 行以内。
 *
 * 段落作用（系统提示词中的"用户当前页面信息"小节 + "系统全量业务状态"小节）：
 *   - 页面路径/标题/操作意图/数据摘要：让助手知道用户"在哪里、做什么"
 *   - 系统全量业务指标（账号/内容/线索/客服/跟进/素材/选题/AI任务/团队/仪表盘）：
 *     让助手具备完整的系统状态画像，可主动提醒用户处理待办事项
 *   - 末尾"关键指令"：明确告诉助手当前页面优先级与各业务状态的提醒策略
 *
 * 依赖关系：
 *   - 仅依赖 NormalizedContext 类型（type-only import，无运行时循环依赖）
 *   - 由 ChatProxyPromptService.buildSystemPrompt 调用
 */

/**
 * 构建用户当前页面信息 + 系统全量业务状态段落
 *
 * @param ctx 规范化后的上下文（由 ChatProxyPromptService.normalizeContext 生成）
 * @returns 拼接好的 Markdown 字符串
 */
export function buildPageContextSection(ctx: NormalizedContext): string {
  const page = ctx.currentPage || '未知页面';
  const title = ctx.pageTitle || '';
  const intent = ctx.pageIntent || '';
  const summary = ctx.dataSummary || '';
  const sysSummary = ctx.systemConfigSummary || '';
  const accountCount = ctx.boundAccountCount || 0;
  const contentCount = ctx.contentCount || 0;
  const leadCount = ctx.leadCount || 0;
  const csOpenCount = ctx.customerServiceOpenCount || 0;
  const followUpToday = ctx.followUpTodayCount || 0;
  const assetCount = ctx.assetCount || 0;
  const topicCount = ctx.topicCount || 0;
  const aiActive = ctx.aiTaskActiveCount || 0;
  const teamCount = ctx.teamMemberCount || 0;
  const dashboardSummary = ctx.dashboardSummary || '';

  const lines: string[] = [];

  lines.push(`## 用户当前页面信息（实时）`);
  lines.push(`- 页面路径：\`${page}\``);

  if (title) {
    lines.push(`- 页面标题：${title}`);
  }
  if (intent) {
    lines.push(`- 用户操作意图：${intent}`);
  }
  if (summary) {
    lines.push(`- 页面当前数据摘要：${summary}`);
  }

  // 全量业务数据状态：让AI助手具备系统完整画像
  lines.push('');
  lines.push(`### 系统全量业务状态（实时同步）`);

  // 仪表盘核心指标
  if (dashboardSummary) {
    lines.push(`- 仪表盘核心指标：${dashboardSummary}`);
  }

  // 账号矩阵
  if (accountCount > 0) {
    lines.push(`- 已绑定账号数：${accountCount} 个`);
  } else {
    lines.push(`- 已绑定账号数：0 [警告]（尚未绑定任何平台账号，AI生成的内容无法发布）`);
  }

  // 内容与发布
  if (contentCount > 0) {
    lines.push(`- 内容库总数：${contentCount} 篇`);
  }
  if (ctx.hasActiveCollectionTasks) {
    lines.push(`- 采集任务状态：有进行中的采集任务`);
  }
  if (ctx.hasScheduledPublishes) {
    lines.push(`- 发布队列：有排期待发布内容`);
  }

  // 线索与跟进
  if (leadCount > 0) {
    lines.push(`- 线索总数（未转化）：${leadCount} 条`);
  }
  if (followUpToday > 0) {
    lines.push(`- 今日待跟进任务：${followUpToday} 条 [需及时处理]`);
  }
  if (csOpenCount > 0) {
    lines.push(`- 客服未关闭会话：${csOpenCount} 个 [需及时响应]`);
  }

  // 创作与素材
  if (topicCount > 0) {
    lines.push(`- 选题规划数：${topicCount} 个`);
  }
  if (assetCount > 0) {
    lines.push(`- 素材库资源数：${assetCount} 个`);
  }
  if (aiActive > 0) {
    lines.push(`- AI 任务进行中：${aiActive} 个`);
  }

  // 团队
  if (teamCount > 0) {
    lines.push(`- 团队成员数：${teamCount} 人`);
  }

  // 系统配置摘要
  if (sysSummary) {
    lines.push(`- 系统配置摘要：${sysSummary}`);
  }

  lines.push('');
  lines.push(`> **关键指令**：用户当前正在 \`${page}\` 页面。你的回答必须优先针对这个页面的功能和操作。结合上述系统全量状态给出务实建议：
> - 若账号未绑定（0个），优先引导去 \`/matrix/accounts\` 绑定
> - 若有今日待跟进任务，可提醒用户去 \`/follow-up\` 处理
> - 若有未关闭客服会话，可提醒用户去 \`/customer-service\` 响应
> - 若 AI 任务进行中，可引导去 \`/ai-studio/history\` 查看进度
> - 若有排期待发布，可确认是否需要立即发布或调整排期`);

  return lines.join('\n');
}
