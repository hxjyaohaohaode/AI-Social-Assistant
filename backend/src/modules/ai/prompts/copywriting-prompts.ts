import type { CopyType } from '../dto/copywriting.dto';

/**
 * 文案生成 Prompt 模板（Task 14 SubTask 14.3）
 *
 * 设计意图：
 *   1. COPY_TYPE_PROMPTS 按 7 种文案类型（title/body/script/voiceover/storyboard/tags/seo）
 *      提供专属模板，每种模板针对该类型的内容形态、长度、结构做了专业化约束。
 *   2. COPYWRITING_PROMPTS 保留原平台级模板（向后兼容），当 copyType 未指定时使用。
 *   3. 所有模板共享统一的参数注入：topic/style/tone/keywords/productInfo/referenceContent/hotspot。
 *
 * 不变量：
 *   - copyType 模板的占位符使用 ${params.xxx} 形式，由 buildPromptFromType 注入
 *   - 模板返回纯文本 prompt，由调用方传入 LLM
 */

export interface CopyPromptParams {
  topic: string;
  style?: string;
  tone?: string;
  keywords?: string[];
  productInfo?: string;
  referenceContent?: string;
  /** 引用采集热点拼接后的文本（由后端从 hotspotId 解析后注入） */
  hotspot?: string;
  duration?: number;
}

/**
 * 7 种文案类型的专属 prompt 模板
 *
 * 每个模板设计要点：
 * - title: 强调爆款公式（数字/疑问/反差），输出 5 条候选
 * - body: 平台风格的正文段落，强调结构（钩子→价值→CTA）
 * - script: 视频脚本（分镜号+画面+台词+时长）
 * - voiceover: 纯口播文案，去除画面提示，适合 TTS 直读
 * - storyboard: 分镜表（镜头/景别/画面/动作/台词/时长）
 * - tags: 平台热门标签组合，含主标签+长尾标签
 * - seo: 搜索引擎友好的描述文本，含主关键词与语义相关词
 */
export const COPY_TYPE_PROMPTS: Record<CopyType, (params: CopyPromptParams) => string> = {
  title: (params) => `你是一位爆款标题专家。请基于以下信息生成 5 个具有强吸引力的标题：

主题：${params.topic}
平台风格：${params.style || '通用'}
${params.productInfo ? `产品信息：${params.productInfo}\n` : ''}${params.keywords?.length ? `关键词：${params.keywords.join('、')}\n` : ''}${params.hotspot ? `参考热点：${params.hotspot}\n` : ''}${params.referenceContent ? `参考内容：${params.referenceContent}\n` : ''}
要求：
1. 每条标题 15-25 字
2. 至少 3 条包含具体数字
3. 至少 1 条使用疑问句式引发好奇心
4. 至少 1 条使用反差/对比手法
5. 避免标题党但要有信息增量
6. 适配${params.style || '通用'}风格调性

请以 JSON 数组格式返回 5 条标题：
{ "titles": ["标题1", "标题2", "标题3", "标题4", "标题5"] }`,

  body: (params) => `你是一位资深内容文案师。请基于以下信息撰写一段完整的正文内容：

主题：${params.topic}
风格：${params.style || 'professional'}
${params.tone ? `语气：${params.tone}\n` : ''}${params.productInfo ? `产品信息：${params.productInfo}\n` : ''}${params.keywords?.length ? `关键词：${params.keywords.join('、')}\n` : ''}${params.hotspot ? `参考热点：${params.hotspot}\n` : ''}${params.referenceContent ? `参考内容：${params.referenceContent}\n` : ''}
要求：
1. 结构：强钩子开头（3 行内抓住注意）→ 价值展开（2-3 段）→ 行动号召结尾
2. 字数 300-800 字，分段清晰，每段不超过 4 行
3. 自然融入关键词，避免堆砌
4. ${params.style === 'professional' ? '语气专业但有温度' : params.style === 'humorous' ? '语气轻松幽默，可适当使用网络梗' : '语气贴近用户日常表达'}
5. 包含至少 1 处场景化描述或具体案例
6. 不输出标题与标签，仅输出正文

请直接输出正文 Markdown 文本，不要包裹在 JSON 中。`,

  script: (params) => `你是一位短视频脚本专家。请基于以下信息创作一份完整的视频脚本：

主题：${params.topic}
平台风格：${params.style || 'trending'}
目标时长：${params.duration || 30} 秒
${params.productInfo ? `产品信息：${params.productInfo}\n` : ''}${params.keywords?.length ? `关键词：${params.keywords.join('、')}\n` : ''}${params.hotspot ? `参考热点：${params.hotspot}\n` : ''}${params.referenceContent ? `参考内容：${params.referenceContent}\n` : ''}
要求：
1. 开头 3 秒必须有强钩子（提问/悬念/反转/数字冲击）
2. 全片分 4-6 个镜头段落，每段标注预估时长
3. 每个段落包含：画面描述 + 口播台词 + 字幕文案
4. 口播使用口语化短句，单句不超过 15 字
5. 结尾有明确 CTA（关注/点赞/评论/点击链接）
6. 总时长严格控制在 ${params.duration || 30} 秒以内

请以 Markdown 表格格式输出：
| 镜头 | 时长 | 画面描述 | 口播台词 | 字幕文案 |
|------|------|---------|---------|---------|
| 1 | 0-3s | ... | ... | ... |`,

  voiceover: (params) => `你是一位专业的口播文案师。请基于以下信息撰写一段适合直接朗读的口播文案：

主题：${params.topic}
风格：${params.style || 'professional'}
${params.tone ? `语气：${params.tone}\n` : ''}${params.productInfo ? `产品信息：${params.productInfo}\n` : ''}${params.keywords?.length ? `关键词：${params.keywords.join('、')}\n` : ''}${params.hotspot ? `参考热点：${params.hotspot}\n` : ''}${params.referenceContent ? `参考内容：${params.referenceContent}\n` : ''}
要求：
1. 仅输出可直接朗读的口播文本，不包含画面提示、镜头描述、分镜号等
2. 全文 ${Math.round((params.duration || 30) * 4)}-${Math.round((params.duration || 30) * 5)} 字（按 4-5 字/秒估算）
3. 句子简短，单句不超过 20 字，便于主播换气
4. 避免书面化表达与生僻字，避免连读歧义
5. 包含明确的开场钩子与结尾 CTA
6. 适当使用停顿标记（用「，」分隔短句）

请直接输出口播文本，不要包裹在 JSON 中，不要使用 Markdown 标题。`,

  storyboard: (params) => `你是一位分镜师。请基于以下信息输出一份完整的视频分镜表：

主题：${params.topic}
风格：${params.style || 'trending'}
目标时长：${params.duration || 30} 秒
${params.productInfo ? `产品信息：${params.productInfo}\n` : ''}${params.keywords?.length ? `关键词：${params.keywords.join('、')}\n` : ''}${params.hotspot ? `参考热点：${params.hotspot}\n` : ''}${params.referenceContent ? `参考内容：${params.referenceContent}\n` : ''}
要求：
1. 全片分 5-8 个镜头，每个镜头独立成行
2. 每个镜头标注：景别（特写/近景/中景/全景/远景）、机位运动（推/拉/摇/移/固定）、画面内容、人物动作、道具、台词/字幕、预估时长
3. 第一个镜头必须为钩子镜头（视觉冲击或悬念设置）
4. 最后一个镜头为 CTA 镜头（产品露出/Logo/二维码/关注引导）
5. 镜头之间过渡自然，标注转场方式（硬切/叠化/划像）
6. 总时长合计不超过 ${params.duration || 30} 秒

请以 Markdown 表格格式输出：
| 镜头号 | 景别 | 机位 | 画面内容 | 人物动作 | 道具 | 台词/字幕 | 时长 | 转场 |
|--------|------|------|---------|---------|------|----------|------|------|
| 1 | 特写 | 推 | ... | ... | ... | ... | 3s | 硬切 |`,

  tags: (params) => `你是一位社交媒体标签策略师。请基于以下信息生成一组高曝光的话题标签：

主题：${params.topic}
平台风格：${params.style || '通用'}
${params.productInfo ? `产品信息：${params.productInfo}\n` : ''}${params.keywords?.length ? `已有关键词：${params.keywords.join('、')}\n` : ''}${params.hotspot ? `参考热点：${params.hotspot}\n` : ''}
要求：
1. 输出 10-15 个标签，按"主标签 / 副标签 / 长尾标签"三类分组
2. 主标签 3-5 个：高搜索量、强相关，覆盖主题核心词
3. 副标签 4-6 个：场景化、人群化，扩大触达面
4. 长尾标签 3-4 个：低竞争、高转化，精准触达目标用户
5. 每个标签 2-8 字，不含空格与特殊符号
6. 不要使用与主题完全无关的引流标签

请以 JSON 格式返回：
{
  "main": ["标签1", "标签2"],
  "sub": ["标签3", "标签4"],
  "longTail": ["标签5", "标签6"]
}`,

  seo: (params) => `你是一位 SEO 文案专家。请基于以下信息撰写一段搜索引擎友好的描述文本：

主题：${params.topic}
${params.productInfo ? `产品信息：${params.productInfo}\n` : ''}${params.keywords?.length ? `主关键词：${params.keywords[0] || ''}\n语义相关词：${params.keywords.slice(1).join('、') || '无'}\n` : ''}${params.hotspot ? `参考热点：${params.hotspot}\n` : ''}${params.referenceContent ? `参考内容：${params.referenceContent}\n` : ''}
要求：
1. 输出一段 120-160 字的 Meta Description（适合搜索引擎结果页展示）
2. 主关键词必须在文本前 80 字内出现至少 1 次
3. 自然融入 2-3 个语义相关词（LSI Keywords）
4. 文本需具有可读性与吸引力，避免关键词堆砌
5. 结尾包含一个软性 CTA（如"了解更多""立即查看"）
6. 同时输出 3-5 个适合作为页面 H2 的小标题

请以 JSON 格式返回：
{
  "metaDescription": "120-160字的描述文本",
  "h2": ["小标题1", "小标题2", "小标题3"]
}`,
};

/**
 * 按 copyType 构造专属 prompt
 *
 * 设计意图：单一入口，避免 ai.controller.ts 与 copywriting.service.ts 各自拼接。
 * 当 copyType 未提供时返回 null，调用方降级到原平台级模板。
 */
export function buildPromptFromType(copyType: CopyType, params: CopyPromptParams): string {
  const builder = COPY_TYPE_PROMPTS[copyType];
  if (!builder) {
    throw new Error(`不支持的文案类型: ${copyType}`);
  }
  return builder(params);
}

export const COPYWRITING_PROMPTS: Record<string, (params: Record<string, unknown>) => string> = {
  xiaohongshu_review: (params) => `你是一位小红书爆款文案专家。请根据以下要求创作小红书种草文案：

主题：${params.topic}
风格：${params.style}
关键词：${(params.keywords as string[])?.join('、') || '无特定关键词'}
产品信息：${params.productInfo || '无'}

要求：
1. 标题要有吸引力，使用emoji和数字，控制在20字以内
2. 正文使用小红书风格：短句、分段、emoji点缀、口语化
3. 必须包含3-5个相关话题标签（#开头）
4. 封面文案要简洁有力，5-10字
5. ${params.style === 'professional' ? '语气专业但不失亲和力' : '语气轻松活泼，像朋友推荐'}
6. 字数控制在300-800字
7. 提供一条引导用户互动的评论引导语（commentGuide），用于在评论区置顶引导讨论

请以JSON格式返回：
{
  "title": "标题",
  "body": "正文内容",
  "hashtags": ["标签1", "标签2", "标签3"],
  "coverText": "封面文案",
  "commentGuide": "引导用户互动的评论文案"
}`,

  douyin_review: (params) => `你是一位抖音短视频脚本专家。请根据以下要求创作抖音短视频文案：

主题：${params.topic}
风格：${params.style}
关键词：${(params.keywords as string[])?.join('、') || '无特定关键词'}
产品信息：${params.productInfo || '无'}

要求：
1. 开头3秒必须有强钩子（提问/悬念/反转）
2. 脚本时长控制在${params.duration || 30}秒以内
3. 使用口语化表达，适合朗读
4. 包含明确的行动号召(CTA)
5. 话题标签3-5个
6. 提供一条引导用户互动的评论引导语（commentGuide），用于在评论区置顶引导讨论

请以JSON格式返回：
{
  "title": "视频标题",
  "body": "脚本内容（含画面提示）",
  "hashtags": ["标签1", "标签2", "标签3"],
  "coverText": "封面文案",
  "hook": "开头钩子文案",
  "commentGuide": "引导用户互动的评论文案"
}`,

  wechat_channel_review: (params) => `你是一位微信视频号内容专家。请根据以下要求创作微信视频号文案：

主题：${params.topic}
风格：${params.style}
关键词：${(params.keywords as string[])?.join('、') || '无特定关键词'}
产品信息：${params.productInfo || '无'}
参考内容：${params.referenceContent || '无'}

要求：
1. 标题简洁有力，15字以内
2. 内容偏向知识分享或情感共鸣
3. 语气温和专业，适合中年用户群体
4. 包含2-3个话题标签
5. 引导关注和点赞
6. 提供一条引导用户互动的评论引导语（commentGuide），用于在评论区置顶引导讨论

请以JSON格式返回：
{
  "title": "标题",
  "body": "正文内容",
  "hashtags": ["标签1", "标签2"],
  "coverText": "封面文案",
  "commentGuide": "引导用户互动的评论文案"
}`,
};
