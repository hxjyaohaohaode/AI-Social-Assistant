import 'reflect-metadata';
import {
  RequirePermissions,
  RequireOperation,
  PERMISSIONS_KEY,
  OPERATION_KEY,
} from './permissions.decorator';

/**
 * 权限装饰器分支覆盖测试（Task 6.1.1）
 *
 * 覆盖点：RequirePermissions OR 元数据、RequireOperation 的 operation: 前缀
 * 自动补全与已带前缀原样保留两分支。
 */
class Probe {
  @RequirePermissions('menu:dashboard', 'menu:settings')
  menus(): void {}

  @RequireOperation('publish_content')
  rawOperation(): void {}

  @RequireOperation('operation:create_content')
  prefixedOperation(): void {}
}

describe('权限装饰器（元数据 key 体系）', () => {
  it('RequirePermissions → OR 语义权限码数组', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, Probe.prototype.menus)).toEqual([
      'menu:dashboard',
      'menu:settings',
    ]);
  });

  it('RequireOperation 无前缀 → 自动补全 operation:', () => {
    expect(Reflect.getMetadata(OPERATION_KEY, Probe.prototype.rawOperation)).toEqual([
      'operation:publish_content',
    ]);
  });

  it('RequireOperation 已带前缀 → 原样保留不重复补全', () => {
    expect(Reflect.getMetadata(OPERATION_KEY, Probe.prototype.prefixedOperation)).toEqual([
      'operation:create_content',
    ]);
  });
});