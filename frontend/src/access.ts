import type { UserInfo, UserRole } from '@/types/api';

/**
 * P0-05 + P1-08 安全修复:基于用户角色 code 实现权限判断,与后端 JWT role_codes 字段对齐。
 *
 * 变更要点(P1-08):
 * - 仅读取 user.roleCodes(角色 code 数组,与后端 JWT role_codes 一致)
 * - 移除对旧字段 user.roles 的回退兼容(P1-08 已完成迁移,前端 useAuthStore 不再持有 token)
 * - 新增 canLogin:任何已认证用户(user != null 且 roleCodes 非空)
 * - [BUGFIX] 修正 access 函数签名:接收 Umi initialState 对象(而非裸 UserInfo),
 *   与 .umi/plugin-access/runtime.tsx 中 accessFactory(initialState) 调用契约对齐。
 *   此前签名 access(user: UserInfo | null) 导致运行时 user 实际为 { currentUser: ... }
 *   对象,user.roleCodes 恒为 undefined,所有权限判断失效。
 *
 * 权限矩阵(基于 RoleEntity.code):
 * - super_admin：所有权限(通配)
 * - admin / operator / editor / analyst / viewer：按 ROLE_HIERARCHY 层级判断
 *
 * 设计意图：与后端 RoleEntity.code 字段对齐,
 * 前端 access() 由 UmiJS 在路由守卫中调用,控制页面访问与按钮可见性。
 *
 * 来源：JWT 角色字段统一 spec（harden-all-audit-findings P0-05）
 *       httpOnly Cookie 认证 spec（harden-all-audit-findings P1-08）
 *       Umi access 插件运行时契约:src/.umi/plugin-access/runtime.tsx:12
 */

/**
 * Umi initialState 结构 — 与 app.tsx getInitialState 返回值契约一致。
 *
 * 设计意图:
 *   - Umi access 插件在 .umi/plugin-access/runtime.tsx 中调用 accessFactory(initialState),
 *     传入整个 initialState 对象(由 getInitialState 返回),而非 currentUser 字段
 *   - access 函数需自行从 initialState 中提取 currentUser,再进行权限判断
 *   - initialState 可能为 null(应用启动初期或 getInitialState 未完成时)
 */
export interface AppInitialState {
  currentUser?: UserInfo | null;
}

const ROLE_HIERARCHY: Record<UserRole, number> = {
  super_admin: 100,
  admin: 90,
  operator: 70,
  editor: 50,
  analyst: 30,
  viewer: 10,
};

/**
 * 提取用户角色 code 数组 — P1-08:仅读 roleCodes,不再回退旧 roles 字段。
 *
 * 设计意图: P1-08 完成迁移后,前端 useAuthStore 与后端 AuthUserResponse 均以 roleCodes
 * 为权限判断主字段。旧 roles 字段已标记 @deprecated,此处不再读取以避免歧义。
 */
function extractRoleCodes(user: UserInfo | null): string[] {
  if (!user) {
    return [];
  }
  return Array.isArray(user.roleCodes) ? user.roleCodes : [];
}

function hasRoleLevel(user: UserInfo | null, minLevel: number): boolean {
  const roleCodes = extractRoleCodes(user);
  if (roleCodes.length === 0) return false;
  return roleCodes.some((role) => (ROLE_HIERARCHY[role as UserRole] ?? 0) >= minLevel);
}

export default function access(initialState: AppInitialState | null | undefined) {
  // P1-08 [BUGFIX]: 从 initialState 提取 currentUser,与 Umi access 插件运行时契约对齐
  const user = initialState?.currentUser ?? null;
  // 管理员级别（admin / super_admin）：拥有所有权限
  const isAdmin = hasRoleLevel(user, ROLE_HIERARCHY.admin);
  // 运营级别（operator 及以上）：除用户管理外的所有权限
  const isOperator = hasRoleLevel(user, ROLE_HIERARCHY.operator);
  // 编辑级别（editor 及以上）：内容、AI、素材、矩阵管理
  const isEditor = hasRoleLevel(user, ROLE_HIERARCHY.editor);
  // 分析级别（analyst 及以上）：数据分析、仪表盘
  const isAnalyst = hasRoleLevel(user, ROLE_HIERARCHY.analyst);
  // 查看级别（viewer 及以上）：任何已认证且持有角色的用户均至少具备只读权限
  const isViewer = hasRoleLevel(user, ROLE_HIERARCHY.viewer);

  return {
    // P1-08: canLogin — 任何已认证且持有角色的用户(与 canView 等价,语义更清晰)
    // 用于"仅需登录即可访问"的路由(如个人设置)
    canLogin: isViewer,
    // 管理后台（用户管理、系统设置）：仅 admin / super_admin
    canAdmin: isAdmin,
    // 运营操作（发布、矩阵绑定、采集任务）：operator 及以上
    canOperate: isOperator,
    // 内容编辑（AI 创作、内容管理、素材库）：editor 及以上
    canEdit: isEditor,
    // 数据分析（仪表盘、归因分析、线索管理）：analyst 及以上
    canAnalyze: isAnalyst,
    // 基础查看（仪表盘只读、个人数据）：viewer 及以上（即任何已认证用户）
    canView: isViewer,
  };
}
