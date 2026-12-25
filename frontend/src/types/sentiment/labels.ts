/**
 * 品牌舆情标签映射常量（中文显示 + Tag 颜色）。
 *
 * 设计意图：遵循《界面设计规范.md》第二章「色彩系统」灰度调和原则，
 * 所有颜色采用柔和色调，避免纯硬色与 AI 味渐变。
 *
 * 依赖：各子模块的类型定义（monitor/alert/crisis/brand-health）。
 *
 * 信息时效：截至 2026-07-15
 */

import type {
    KeywordCategory,
    PlatformCode,
    SentimentLabel,
} from './monitor';
import type {
    AlertRuleType,
    AlertSeverity,
    AlertStatus,
    AlertChannelType,
} from './alert';
import type {
    CrisisType,
    PlanStatus,
    ResponseStatus,
    TemplateType,
    ScriptType,
} from './crisis';
import type {
    ScorePeriod,
    MetricType,
    NpsStatus,
    NpsQuestionType,
    NpsRespondentType,
    RankingType,
    RankingPeriod,
} from './brand-health';

// ─── 舆情监控相关标签 ───

/** 关键词类别标签 */
export const KEYWORD_CATEGORY_LABELS: Record<KeywordCategory, string> = {
    brand: '品牌名',
    product: '产品名',
    competitor: '竞品名',
    industry: '行业词',
    custom: '自定义',
};

/** 平台标签 */
export const PLATFORM_LABELS: Record<PlatformCode, string> = {
    weibo: '微博',
    douyin: '抖音',
    xiaohongshu: '小红书',
    zhihu: '知乎',
    bilibili: 'B站',
    wechat_oa: '微信公众号',
};

/** 平台主色调（柔和色，符合规范第二章） */
export const PLATFORM_COLORS: Record<PlatformCode, string> = {
    weibo: '#E8633A', // 微博橙红（灰度调和）
    douyin: '#4A4A6E', // 抖音暗色（灰度调和）
    xiaohongshu: '#C73E5C', // 小红书红（灰度调和）
    zhihu: '#4A6FA5', // 知乎蓝（靛青）
    bilibili: '#5B7FC9', // B站蓝（灰度调和）
    wechat_oa: '#3D7A6E', // 公众号青绿（灰度调和）
};

/** 情感倾向标签 */
export const SENTIMENT_LABELS: Record<SentimentLabel, string> = {
    positive: '正面',
    neutral: '中性',
    negative: '负面',
};

/** 情感倾向颜色 */
export const SENTIMENT_COLORS: Record<SentimentLabel, string> = {
    positive: '#3D7A6E', // 柔和青绿
    neutral: '#8E8D89', // 中性灰
    negative: '#C73E3E', // 柔和珊瑚
};

// ─── 预警相关标签 ───

/** 预警规则类型标签 */
export const ALERT_RULE_TYPE_LABELS: Record<AlertRuleType, string> = {
    negative: '负面预警',
    surge: '突发增长',
    trend: '热度趋势',
    keyword: '敏感词命中',
};

/** 预警级别标签 */
export const ALERT_SEVERITY_LABELS: Record<AlertSeverity, string> = {
    normal: '一般',
    important: '重要',
    urgent: '紧急',
};

/** 预警级别颜色（用于 Tag color） */
export const ALERT_SEVERITY_COLORS: Record<AlertSeverity, string> = {
    normal: 'default',
    important: 'warning',
    urgent: 'error',
};

/** 预警状态标签 */
export const ALERT_STATUS_LABELS: Record<AlertStatus, string> = {
    pending: '待确认',
    confirmed: '已确认',
    assigned: '已转派',
    processing: '处理中',
    resolved: '已处理',
    closed: '已关闭',
};

/** 预警状态颜色（用于 Tag color） */
export const ALERT_STATUS_COLORS: Record<AlertStatus, string> = {
    pending: 'error',
    confirmed: 'warning',
    assigned: 'processing',
    processing: 'processing',
    resolved: 'success',
    closed: 'default',
};

/** 预警通道类型标签 */
export const ALERT_CHANNEL_TYPE_LABELS: Record<AlertChannelType, string> = {
    wecom: '企业微信',
    email: '邮件',
    sms: '短信',
    phone: '电话',
    in_app: '站内信',
};

// ─── 危机公关相关标签 ───

/** 危机类型标签 */
export const CRISIS_TYPE_LABELS: Record<CrisisType, string> = {
    product_quality: '产品质量危机',
    service_complaint: '服务投诉危机',
    pr_negative: '负面公关',
    executive_scandal: '高管丑闻',
    data_breach: '数据泄露',
    legal_compliance: '法律合规',
    safety_incident: '安全事故',
    other: '其他',
};

/** 预案状态标签 */
export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = {
    draft: '草稿',
    active: '启用',
    archived: '归档',
};

/** 预案状态颜色 */
export const PLAN_STATUS_COLORS: Record<PlanStatus, string> = {
    draft: 'default',
    active: 'success',
    archived: 'warning',
};

/** 响应流程状态标签 */
export const RESPONSE_STATUS_LABELS: Record<ResponseStatus, string> = {
    alert: '预警触发',
    assessing: '评估中',
    plan_activated: '预案已启动',
    executing: '执行中',
    reviewing: '复盘中',
    closed: '已关闭',
};

/** 响应流程状态颜色 */
export const RESPONSE_STATUS_COLORS: Record<ResponseStatus, string> = {
    alert: 'error',
    assessing: 'warning',
    plan_activated: 'processing',
    executing: 'processing',
    reviewing: 'warning',
    closed: 'default',
};

/** 媒体模板类型标签 */
export const TEMPLATE_TYPE_LABELS: Record<TemplateType, string> = {
    statement: '声明稿',
    interview: '采访话术',
    press_release: '新闻稿',
    qa: 'Q&A',
    social_post: '社媒文案',
    internal_memo: '内部备忘',
};

/** 发言人话术类型标签 */
export const SCRIPT_TYPE_LABELS: Record<ScriptType, string> = {
    core_message: '核心信息',
    bridge: '桥梁话术',
    risk_avoidance: '避险话术',
    empathy: '共情话术',
    commitment: '承诺话术',
};

// ─── 品牌健康度相关标签 ───

/** 评分周期标签 */
export const SCORE_PERIOD_LABELS: Record<ScorePeriod, string> = {
    daily: '日评分',
    weekly: '周评分',
    monthly: '月评分',
    quarterly: '季度评分',
};

/** 健康度指标类型标签 */
export const METRIC_TYPE_LABELS: Record<MetricType, string> = {
    sentiment_index: '情感指数',
    mention_volume: '提及量',
    engagement_rate: '互动率',
    reach: '触达量',
    share_of_voice: '声量份额',
    net_sentiment: '净情感值',
};

/** NPS 调研状态标签 */
export const NPS_STATUS_LABELS: Record<NpsStatus, string> = {
    draft: '草稿',
    active: '进行中',
    paused: '已暂停',
    completed: '已完成',
    archived: '已归档',
};

/** NPS 调研状态颜色 */
export const NPS_STATUS_COLORS: Record<NpsStatus, string> = {
    draft: 'default',
    active: 'success',
    paused: 'warning',
    completed: 'processing',
    archived: 'default',
};

/** NPS 问题类型标签 */
export const NPS_QUESTION_TYPE_LABELS: Record<NpsQuestionType, string> = {
    nps_score: 'NPS 评分',
    open_question: '开放式问题',
    multiple_choice: '多选题',
    rating: '评分',
};

/** NPS 受访者类型标签 */
export const NPS_RESPONDENT_LABELS: Record<NpsRespondentType, string> = {
    promoter: '推荐者',
    passive: '中立者',
    detractor: '贬损者',
};

/** 排名类型标签 */
export const RANKING_TYPE_LABELS: Record<RankingType, string> = {
    reputation: '声誉排名',
    sentiment: '情感排名',
    mention_volume: '提及量排名',
    engagement: '互动量排名',
};

/** 排名周期标签 */
export const RANKING_PERIOD_LABELS: Record<RankingPeriod, string> = {
    weekly: '周排名',
    monthly: '月排名',
    quarterly: '季度排名',
};
