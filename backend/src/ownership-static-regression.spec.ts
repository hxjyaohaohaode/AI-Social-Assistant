import * as fs from 'fs';
import * as path from 'path';

/**
 * C-01 静态防回归断言（Task 1.3）
 *
 * 语义层测试（A/B 双用户）之外，从源码文本层面锁死两类退化：
 * 1. content.service.ts 不得再出现仅含 { id } 的裸查询/更新条件字面量
 *    （合法复合条件必须经 contentCriteria 变量构造，或含 createdBy）；
 * 2. content.controller.ts 的每个数据端点调用必须显式传入 user（actor），
 *    防止未来新增/回退端点漏传导致静默全量访问。
 */

// 本 spec 位于 backend/src 下，源码根即 __dirname（backend/src）
const SRC = __dirname;

function read(rel: string): string {
  return fs.readFileSync(path.join(SRC, rel), 'utf-8');
}

describe('C-01 静态防回归（数据所有权）', () => {
  const serviceSrc = () => read(path.join('modules', 'content', 'content.service.ts'));
  const controllerSrc = () => read(path.join('modules', 'content', 'content.controller.ts'));

  it('content.service 不存在仅含 { id } 的裸 where/条件字面量', () => {
    expect(serviceSrc()).not.toMatch(/where:\s*\{\s*id\s*,?\s*\}/);
  });

  it('content.service 不存在仅含 { id } 的 update/delete criteria 字面量', () => {
    // update(criteria) 的 criteria 一律经 contentCriteria 构造；禁止字面量 { id } 直传
    expect(serviceSrc()).not.toMatch(/\.update\(\s*\{\s*id\s*,?\s*\}\s*,/);
    expect(serviceSrc()).not.toMatch(/\.delete\(\s*\{\s*id\s*,?\s*\}\s*\)/);
  });

  it('content.service 的 update/remove 均检查 affected（0 → 404）', () => {
    const src = serviceSrc();
    const affectedGuards = src.match(/!result\.affected/g) ?? [];
    expect(affectedGuards.length).toBeGreaterThanOrEqual(2);
  });

  it('content.service 的 owner 过滤字段与实体定义一致（createdBy）', () => {
    const src = serviceSrc();
    expect(src).toContain('where.createdBy = scope.ownerId');
    expect(src).toContain("qb.andWhere('c.createdBy = :scopeOwnerId'");
  });

  it('content.controller 全部数据端点显式传 actor（user）', () => {
    const src = controllerSrc();
    expect(src).toContain('findById(id, user)');
    expect(src).toContain('update(id, dto, user)');
    expect(src).toContain('remove(id, user)');
    expect(src).toContain('createVersion(id, user');
    expect(src).toContain('getVersions(id, user)');
    expect(src).toContain('Number(versionB), user)');
    expect(src).toContain('getContentStats(id, user)');
    // findAll 以 user 收尾（filters 对象后追加 actor）
    expect(src).toMatch(/\},\s*user\);/);
  });

  it('search.controller 注入 @CurrentUser 并传入服务', () => {
    const src = read(path.join('modules', 'search', 'search.controller.ts'));
    expect(src).toContain('@CurrentUser() user: AuthenticatedUser');
    expect(src).toMatch(/searchService\.search\([^;]*,\s*user\)/s);
  });

  it('resolveScope 的 ALL 判定口径：data:all_accounts 与 * 通配', () => {
    const src = read(path.join('common', 'utils', 'actor-scope.util.ts'));
    expect(src).toContain("'data:all_accounts'");
    expect(src).toContain("'*'");
  });
});