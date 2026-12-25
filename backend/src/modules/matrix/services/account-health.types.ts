import { PlatformAccountEntity } from '../entities/platform-account.entity';

/**
 * 账号健康监控相关类型定义（Task 18.2）。
 * 从 account-health.service.ts 拆分以满足单文件 ≤300 行规范。
 */

/** 单条告警 */
export interface AccountAlert {
    level: 'warning' | 'critical';
    code: string;
    message: string;
}

/** 单账号健康检测结果 */
export interface AccountHealthResult {
    accountId: string;
    platform: string;
    displayName: string;
    bindingType: 'cookie' | 'oauth' | 'manual';
    status: PlatformAccountEntity['accountStatus'];
    healthScore: number;
    cookieValid: boolean | null;
    tokenValid: boolean | null;
    lastSyncAt: string | null;
    alerts: AccountAlert[];
    checkedAt: string;
}

/** 健康概览条目（轻量，无 API 探测） */
export interface AccountHealthSummaryItem {
    accountId: string;
    platform: string;
    displayName: string;
    bindingType: 'cookie' | 'oauth' | 'manual';
    status: PlatformAccountEntity['accountStatus'];
    healthScore: number;
    lastSyncAt: string | null;
    hasAlerts: boolean;
}
