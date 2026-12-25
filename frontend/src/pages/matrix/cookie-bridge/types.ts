/**
 * Cookie 桥接层管理页 — 本地类型定义。
 *
 * 设计意图：
 *   - 承载 cookie-bridge 目录内各 Tab 组件共享的本地 interface/type
 *   - 实体与枚举类型统一从 @/services/cookie-bridge 导入，此处仅定义页面级本地结构
 */
import type {
  CalibrationStatus,
  CookieEventType,
  CookiePlatform,
  CookiePublishSource,
  CookiePublishStatus,
  EventSeverity,
} from '@/services/cookie-bridge';

/** 桥接层运行状态（GET /cookie-bridge/state） */
export interface BridgeState {
  circuitBreaker: { state: string; failureCount: number };
  spawnRunner: { runningCount: number };
}

/** Python 子系统健康状态（GET /cookie-bridge/health） */
export interface BridgeHealth {
  success: boolean;
  status: string;
  version?: string;
  uptime?: number;
}

/** 事件日志 Tab 筛选条件（GET /cookie-bridge/events 查询参数） */
export interface EventFilters {
  eventType?: CookieEventType;
  severity?: EventSeverity;
  platform?: CookiePlatform;
  accountName?: string;
  startTime?: string;
  endTime?: string;
}

/** 校准记录 Tab 筛选条件（GET /cookie-bridge/calibrations 查询参数） */
export interface CalibrationFilters {
  status?: CalibrationStatus;
  platform?: CookiePlatform;
  accountName?: string;
}

/** 降级追踪 Tab 筛选条件（GET /cookie-bridge/publish-records 查询参数） */
export interface PublishRecordFilters {
  platform?: CookiePlatform;
  accountName?: string;
  status?: CookiePublishStatus;
  publishSource?: CookiePublishSource;
}
