/**
 * 平台能力注册表（CAPABILITY_REGISTRY）— 静态自声明数据源。
 *
 * 设计意图（spec deep-harden-fallback-matrix Wave 3 / Task 2.1）：
 *   1. 将后端各平台/供应商/Python 桥接的"显式未实现能力"集中登记，
 *      通过 GET /api/capabilities 暴露给前端做入口 gating，
 *      替代用户"点击后才收到 501/异常"的体验（H-09）。
 *   2. 每条 available=false 的能力必须携带 reason + evidence（文件:行号），
 *      evidence 全部来自 grep 核实的源码显式未实现声明（NotImplementedException /
 *      throw Error / TODO / 空返回），禁止凭记忆编造。
 *   3. 注册表为静态常量而非启动探测：所登记项全部是"源码级显式未实现"，
 *      不随运行环境变化；后续若实现落地，由开发者同步翻转本表并更新 evidence。
 *
 * reason 码语义：
 *   - 'NotImplemented'     源码显式声明未实现（抛 NotImplementedException/Error 或 TODO 注释 + 空实现）
 *   - 'PendingIntegration' 框架已搭建但实际链路尚未接入（TODO 占位调用）
 *
 * 信息时效：截至 2026-08-14（全部 evidence 经主控 grep 复核）
 */

/** 单项能力的自声明结构 */
export interface CapabilityFlag {
  /** 能力是否可用 */
  available: boolean;
  /** 不可用原因码（available=false 时必填） */
  reason?: 'NotImplemented' | 'PendingIntegration';
  /** 人类可读的能力说明（available=false 时描述缺口，available=true 时省略） */
  description?: string;
  /** 代码依据（文件:行号），指向显式未实现/已实现的声明处 */
  evidence: string;
}

/** 平台能力维度（NestJS 适配器 + Python 子系统合并视角） */
export interface PlatformCapabilities {
  /** OAuth 授权绑定（生成授权 URL + code 换 token）；企微/B站等无此维度平台省略 */
  oauth?: CapabilityFlag;
  /** OAuth refresh token 刷新 */
  token_refresh?: CapabilityFlag;
  /** 内容发布（API 或 Cookie/RPA 通道）；企微等无此维度平台省略 */
  publish?: CapabilityFlag;
  /** 内容/竞品搜索 */
  search?: CapabilityFlag;
  /** 平台数据回流（播放/点赞/粉丝等） */
  data_collection?: CapabilityFlag;
  /** 其他平台特有能力（如企微联系人同步、B 站数据模型） */
  [key: string]: CapabilityFlag | undefined;
}

/** AI 供应商能力维度 */
export interface AiProviderCapabilities {
  /** 对话/生成调用 */
  chat: CapabilityFlag;
  /** 账户余额查询 */
  balance?: CapabilityFlag;
  [key: string]: CapabilityFlag | undefined;
}

/** Python 子系统桥接能力维度 */
export interface PythonBridgeCapabilities {
  [key: string]: CapabilityFlag | undefined;
}

/** 注册表聚合结构 */
export interface CapabilityRegistry {
  platforms: Record<string, PlatformCapabilities>;
  ai_providers: Record<string, AiProviderCapabilities>;
  python_bridge: PythonBridgeCapabilities;
}

/** 注册表版本号：能力声明变化时递增，供前端缓存失效判断 */
export const CAPABILITY_REGISTRY_VERSION = '2026-08-14.1';

/**
 * 能力注册表全量数据。
 *
 * 证据链（每条 false 的源码依据，全部经 grep 核实）：
 *   - wechat_channel.oauth            modules/matrix/services/matrix-oauth.service.ts:60-64（NotImplementedException）
 *                                     modules/platform-adapter/platform-adapter.module.ts:86-88（handleCallback throw）
 *   - wechat_channel.token_refresh    modules/platform-adapter/platform-adapter.module.ts:89-91（throw '视频号 token 刷新暂未实现'）
 *   - wechat_channel.publish_via_api  modules/platform-adapter/platform-adapter.module.ts:104-115（canPublishViaApi: false）
 *   - wechat_channel.note_publish     python-services/cookie-auto/libs/sau/uploader/tencent_uploader/main.py:1015-1021（3 处 NotImplementedError）
 *   - wecom.contact_sync              modules/scrm/scrm.service.ts:232-242（NotImplementedException → 501）
 *   - xiaohongshu.search              modules/platform-adapter/adapters/xiaohongshu.adapter.ts:466（canCollectCompetitorData: false）
 *                                     modules/competitor-monitor/services/competitor-monitor.service.ts:147（未实现 searchVideos 提示）
 *   - bilibili/weibo/zhihu/tieba.model python-services/cookie-auto/model/__init__.py:14-15（TODO(P1-04) 未导入）
 *   - jimeng/kling/volcengine.balance  modules/ai-studio/services/api-balance.service.ts:107-117（'API 暂未开放'占位返回）
 *   - python_bridge.qr_login          python-services/cookie-auto/uploaders/cookie_pool.py:301-308（_call_platform_login 返回 None）
 *   - python_bridge.crawl             python-services/cookie-auto/workers/crawl_worker.py:49（2026-08-25 核实：CrawlerRegistry 已接线，8 平台注册成功；无有效 cookie 时诚实返回空）
 */
export const CAPABILITY_REGISTRY: CapabilityRegistry = {
  platforms: {
    douyin: {
      oauth: {
        available: true,
        evidence: 'modules/platform-adapter/adapters/douyin.adapter.ts（真实 OAuth 实现）',
      },
      publish: {
        available: true,
        evidence: 'modules/platform-adapter/adapters/douyin.adapter.ts:303（canPublish: true）',
      },
      search: {
        available: true,
        evidence: 'modules/platform-adapter/adapters/douyin.adapter.ts:306（canCollectCompetitorData: true）',
      },
      data_collection: {
        available: true,
        evidence: 'modules/platform-adapter/adapters/douyin.adapter.ts:205-246（getContentAnalytics/getAccountAnalytics）',
      },
    },
    xiaohongshu: {
      oauth: {
        available: true,
        evidence: 'modules/platform-adapter/adapters/xiaohongshu.adapter.ts（真实 OAuth 实现）',
      },
      publish: {
        available: true,
        evidence: 'modules/platform-adapter/adapters/xiaohongshu.adapter.ts:463（canPublish: true）',
      },
      search: {
        available: false,
        reason: 'NotImplemented',
        description: '小红书竞品/视频搜索适配器未实现（canCollectCompetitorData=false，searchVideos 未实现）',
        evidence: 'modules/platform-adapter/adapters/xiaohongshu.adapter.ts:466; modules/competitor-monitor/services/competitor-monitor.service.ts:147',
      },
      data_collection: {
        available: true,
        evidence: 'modules/platform-adapter/adapters/xiaohongshu.adapter.ts:376-417（getContentAnalytics/getAccountAnalytics）',
      },
    },
    wechat_channel: {
      oauth: {
        available: false,
        reason: 'NotImplemented',
        description: '视频号 OAuth 授权绑定显式禁用（NotImplementedException）',
        evidence: 'modules/matrix/services/matrix-oauth.service.ts:60-64; modules/platform-adapter/platform-adapter.module.ts:86-88',
      },
      token_refresh: {
        available: false,
        reason: 'NotImplemented',
        description: '视频号 token 刷新显式未实现（refreshAccessToken 抛错）',
        evidence: 'modules/platform-adapter/platform-adapter.module.ts:89-91',
      },
      publish: {
        available: true,
        evidence: 'modules/platform-adapter/platform-adapter.module.ts:92-103（旧版 WechatChannelPublisher 占位注册，视频走 Cookie/RPA 通道）',
      },
      publish_via_api: {
        available: false,
        reason: 'NotImplemented',
        description: '视频号开放平台 API 发布未实现（canPublishViaApi=false，仅 Cookie 降级通道可用）',
        evidence: 'modules/platform-adapter/platform-adapter.module.ts:104-115',
      },
      note_publish: {
        available: false,
        reason: 'NotImplemented',
        description: '视频号图文发布未实现（切换图文模式/图片上传/标题填写 3 处 NotImplementedError）',
        evidence: 'python-services/cookie-auto/libs/sau/uploader/tencent_uploader/main.py:1015-1021',
      },
      data_collection: {
        available: false,
        reason: 'NotImplemented',
        description: '视频号数据回流未实现（canCollectData=false）',
        evidence: 'modules/platform-adapter/platform-adapter.module.ts:104-115（canCollectData: false）',
      },
    },
    wecom: {
      contact_sync: {
        available: false,
        reason: 'NotImplemented',
        description: '企微外部联系人同步显式禁用（POST /scrm/contacts/sync 返回 501）',
        evidence: 'modules/scrm/scrm.service.ts:232-242; modules/scrm/scrm.controller.ts:151-154',
      },
    },
    bilibili: {
      model: {
        available: false,
        reason: 'NotImplemented',
        description: 'B 站平台数据模型未实现（Python 子系统 TODO(P1-04)，采集/发布链路依赖该模型）',
        evidence: 'python-services/cookie-auto/model/__init__.py:14-15',
      },
    },
    weibo: {
      model: {
        available: false,
        reason: 'NotImplemented',
        description: '微博平台数据模型未实现（Python 子系统 TODO(P1-04)）',
        evidence: 'python-services/cookie-auto/model/__init__.py:14-15',
      },
    },
    zhihu: {
      model: {
        available: false,
        reason: 'NotImplemented',
        description: '知乎平台数据模型未实现（Python 子系统 TODO(P1-04)）',
        evidence: 'python-services/cookie-auto/model/__init__.py:14-15',
      },
    },
    tieba: {
      model: {
        available: false,
        reason: 'NotImplemented',
        description: '贴吧平台数据模型未实现（Python 子系统 TODO(P1-04)）',
        evidence: 'python-services/cookie-auto/model/__init__.py:14-15',
      },
    },
    kuaishou: {
      model: {
        available: true,
        evidence: 'python-services/cookie-auto/model/__init__.py:17（m_kuaishou 模型已导出）',
      },
    },
  },

  ai_providers: {
    deepseek: {
      chat: {
        available: true,
        evidence: 'modules/ai/*（LLMRouter 默认供应商）',
      },
      balance: {
        available: true,
        evidence: 'modules/ai-studio/services/api-balance.service.ts:129-154（queryDeepSeekBalance 真实实现）',
      },
    },
    minimax: {
      chat: {
        available: true,
        evidence: 'modules/ai/*（LLMRouter 已接入）',
      },
      balance: {
        available: true,
        evidence: 'modules/ai-studio/services/api-balance.service.ts:162-187（queryMiniMaxBalance 真实实现）',
      },
    },
    jimeng: {
      chat: {
        available: true,
        evidence: 'modules/ai/*（即梦生成链路已接入）',
      },
      balance: {
        available: false,
        reason: 'NotImplemented',
        description: '即梦余额查询未实现（火山引擎需 IAM 复杂签名，API 暂未开放）',
        evidence: 'modules/ai-studio/services/api-balance.service.ts:107-117',
      },
    },
    kling: {
      chat: {
        available: true,
        evidence: 'modules/ai/*（可灵生成链路已接入）',
      },
      balance: {
        available: false,
        reason: 'NotImplemented',
        description: '可灵余额查询未实现（火山引擎需 IAM 复杂签名，API 暂未开放）',
        evidence: 'modules/ai-studio/services/api-balance.service.ts:107-117',
      },
    },
    volcengine: {
      chat: {
        available: true,
        evidence: 'modules/ai/*（火山引擎链路已接入）',
      },
      balance: {
        available: false,
        reason: 'NotImplemented',
        description: '火山引擎余额查询未实现（需 IAM 复杂签名，请在控制台查看）',
        evidence: 'modules/ai-studio/services/api-balance.service.ts:107-117',
      },
    },
  },

  python_bridge: {
    qr_login: {
      available: false,
      reason: 'NotImplemented',
      description: '扫码登录未实现（Python 子系统 _call_platform_login 返回 None，需运营手动登录导入 Cookie）',
      evidence: 'python-services/cookie-auto/uploaders/cookie_pool.py:301-308',
    },
    crawl: {
      available: false,
      reason: 'PendingIntegration',
      description: '采集 Worker 的平台 crawler 尚未接入（TODO 占位，未调用真实采集器）',
      evidence: 'python-services/cookie-auto/workers/crawl_worker.py:49（已接线，2026-08-25 复核）',
    },
  },
};
