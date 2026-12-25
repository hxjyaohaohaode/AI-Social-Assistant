/**
 * 数据所有权范围解析（Task 1.3 / Critical C-01）
 *
 * 设计意图：
 * 1. C-01 修复的核心口径——"权限码只管能否进功能，数据归属必须落入查询条件"。
 *    服务层所有按实体 id 的读取/更新/删除，都必须先经 resolveScope 得到数据范围，
 *    再把 ownerId 复合进 where/criteria（scope='OWN' 时），否则跨用户 UUID 即可越权。
 * 2. ALL 分支判定与 jwt.strategy（AuthenticatedUser.permissions）及
 *    auth/helpers/data-scope.helper.ts 的优先级保持一致：
 *    '*' 通配符（super_admin 种子角色）或显式 'data:all_accounts' → 全量数据。
 * 3. 纯函数、零依赖（结构化最小入参），content/search/fixed-assets 与后续
 *    Task 2.2 批量端点、Wave 5 闭环模块统一复用，禁止各模块自行判定口径。
 */

/** resolveScope 的最小结构化入参（AuthenticatedUser 天然满足） */
export interface ScopedActor {
  id: string;
  /** 聚合后的权限码数组；省略视为无任何数据范围权限（即 OWN） */
  permissions?: readonly string[];
}

/**
 * 解析结果：
 * - { scope: 'ALL', ownerId }  管理员全量数据范围（data:all_accounts / '*'）
 * - { scope: 'OWN', ownerId }  默认范围：仅 ownerId 本人创建的数据
 */
export type ActorScope = { scope: 'ALL' | 'OWN'; ownerId: string };

const ALL_SCOPE_PERMISSIONS = new Set(['*', 'data:all_accounts']);

export function resolveScope(actor: ScopedActor): ActorScope {
  const permissions = actor.permissions ?? [];
  for (const code of permissions) {
    if (ALL_SCOPE_PERMISSIONS.has(code)) {
      return { scope: 'ALL', ownerId: actor.id };
    }
  }
  return { scope: 'OWN', ownerId: actor.id };
}

/** scope 是否为全量数据范围（查询不加 owner 过滤的唯一合法情形） */
export function isAllScope(scope: ActorScope): boolean {
  return scope.scope === 'ALL';
}