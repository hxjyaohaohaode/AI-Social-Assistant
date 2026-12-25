import 'reflect-metadata';
import { AuditLog, AUDIT_LOG_KEY } from './audit-log.decorator';
import type { AuditAction } from '../entities/audit-log.entity';

/**
 * AuditLog 装饰器分支覆盖测试（Task 6.1.1）
 *
 * 覆盖点：options.captureBefore 缺省 ?? false 与显式 true 两分支、元数据写入。
 */
class Probe {
  @AuditLog('create' as AuditAction, 'content')
  createOne(): void {}

  @AuditLog('approve' as AuditAction, 'review', { captureBefore: true })
  approveOne(): void {}
}

describe('AuditLog 装饰器（元数据声明）', () => {
  it('无 options → captureBefore 缺省 false', () => {
    const meta = Reflect.getMetadata(AUDIT_LOG_KEY, Probe.prototype.createOne) as {
      captureBefore: boolean;
    };
    expect(meta).toMatchObject({ action: 'create', entityType: 'content', captureBefore: false });
  });

  it('options.captureBefore=true → 原样写入', () => {
    const meta = Reflect.getMetadata(AUDIT_LOG_KEY, Probe.prototype.approveOne) as {
      captureBefore: boolean;
    };
    expect(meta).toMatchObject({ action: 'approve', entityType: 'review', captureBefore: true });
  });

  it('未装饰方法 → 无审计元数据', () => {
    expect(Reflect.getMetadata(AUDIT_LOG_KEY, Probe.prototype)).toBeUndefined();
  });
});