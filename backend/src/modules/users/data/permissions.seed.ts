import { DataSource } from 'typeorm';
import { RbacPermissionEntity } from '../entities/rbac-permission.entity';

/**
 * RBAC 权限种子数据 — 标准 RBAC 权限目录定义。
 *
 * 设计意图：
 *   1. 集中定义所有可用权限代码（code/name/resource/action），供 seedRbacPermissions 写入 rbac_permission 表
 *   2. roles.seed.ts 中 super_admin 通过 ALL_PERMISSION_CODES 自动获得全部权限，避免维护两份清单
 *   3. 权限代码格式 "resource:action"（如 content:create），与 PermissionGuard 校验路径一致
 *   4. resource 与 action 双字段建立复合索引，便于按资源批量加载权限
 *
 * 与 database/seeds/roles.seed.ts（旧版 permissions）的关系：
 *   - 旧版基于 PermissionEntity（type: menu/data/operation），用于前端菜单可见性
 *   - 新版基于 RbacPermissionEntity（resource + action），用于后端 API 细粒度校验
 *   - 两套权限系统共存，互不冲突
 *
 * 信息时效：截至 2026-07-19
 */

/** 单条权限种子项类型 */
export interface RbacPermissionSeedItem {
    code: string;
    name: string;
    description: string;
    resource: string;
    action: string;
}

/**
 * 全部权限目录 — 涵盖内容/素材/客户/矩阵/AI/审核/系统 7 大资源域。
 *
 * 命名约定：
 *   - resource：业务领域名（snake_case，如 content / smart_asset / customer）
 *   - action：标准动作（create / view / edit / delete / publish / review / assign / export 等）
 *   - code：`${resource}:${action}` 全局唯一
 */
export const RBAC_PERMISSIONS: RbacPermissionSeedItem[] = [
    // ── 内容域 ──
    { code: 'content:create', name: '创建内容', description: '创建新内容（图文/视频/混合）', resource: 'content', action: 'create' },
    { code: 'content:view', name: '查看内容', description: '查看内容列表与详情', resource: 'content', action: 'view' },
    { code: 'content:edit', name: '编辑内容', description: '修改已有内容', resource: 'content', action: 'edit' },
    { code: 'content:delete', name: '删除内容', description: '删除内容（软删除到回收站）', resource: 'content', action: 'delete' },
    { code: 'content:publish', name: '发布内容', description: '将内容发布到外平台', resource: 'content', action: 'publish' },
    { code: 'content:review', name: '审核内容', description: '审核内容质量与合规性', resource: 'content', action: 'review' },

    // ── 智能素材库域 ──
    { code: 'smart_asset:upload', name: '上传素材', description: '上传新素材到素材库', resource: 'smart_asset', action: 'upload' },
    { code: 'smart_asset:view', name: '查看素材', description: '查看素材库列表与详情', resource: 'smart_asset', action: 'view' },
    { code: 'smart_asset:edit', name: '编辑素材', description: '编辑素材标签、元数据', resource: 'smart_asset', action: 'edit' },
    { code: 'smart_asset:delete', name: '删除素材', description: '删除素材', resource: 'smart_asset', action: 'delete' },
    { code: 'smart_asset:tag', name: '打标签', description: '为素材打标签（手动/规则）', resource: 'smart_asset', action: 'tag' },
    { code: 'smart_asset:cluster', name: '聚类素材', description: '执行素材 AI 聚类', resource: 'smart_asset', action: 'cluster' },

    // ── 客户域 ──
    { code: 'customer:view', name: '查看客户', description: '查看客户列表与画像', resource: 'customer', action: 'view' },
    { code: 'customer:edit', name: '编辑客户', description: '编辑客户信息与画像', resource: 'customer', action: 'edit' },
    { code: 'customer:assign', name: '分配客户', description: '将客户分配给员工跟进', resource: 'customer', action: 'assign' },
    { code: 'customer:export', name: '导出客户', description: '导出客户数据为文件', resource: 'customer', action: 'export' },

    // ── 矩阵域 ──
    { code: 'matrix:account_manage', name: '账号管理', description: '管理平台账号（绑定/解绑/刷新）', resource: 'matrix', action: 'account_manage' },
    { code: 'matrix:publish', name: '矩阵发布', description: '矩阵批量发布内容', resource: 'matrix', action: 'publish' },
    { code: 'matrix:group_manage', name: '分组管理', description: '管理账号分组', resource: 'matrix', action: 'group_manage' },

    // ── AI 工作室域 ──
    { code: 'ai_studio:generate', name: 'AI 生成', description: '调用 AI 生成文案/图片/视频', resource: 'ai_studio', action: 'generate' },
    { code: 'ai_studio:history', name: '查看历史', description: '查看 AI 生成历史记录', resource: 'ai_studio', action: 'history' },
    { code: 'ai_studio:delete', name: '删除历史', description: '删除 AI 生成历史', resource: 'ai_studio', action: 'delete' },

    // ── 审核域 ──
    { code: 'review:approve', name: '审核通过', description: '审核内容/素材通过', resource: 'review', action: 'approve' },
    { code: 'review:reject', name: '审核驳回', description: '审核内容/素材驳回', resource: 'review', action: 'reject' },
    { code: 'review:regenerate', name: '重新生成', description: '审核驳回后触发 AI 重新生成', resource: 'review', action: 'regenerate' },

    // ── 系统域 ──
    { code: 'audit:view', name: '查看审计', description: '查看审计日志', resource: 'audit', action: 'view' },
    { code: 'system:user_manage', name: '用户管理', description: '管理系统用户与角色分配', resource: 'system', action: 'user_manage' },
    { code: 'system:model_manage', name: '模型管理', description: '管理 AI 模型配置', resource: 'system', action: 'model_manage' },
    { code: 'system:settings', name: '系统设置', description: '修改系统级配置', resource: 'system', action: 'settings' },
];

/**
 * 权限种子入口 — 幂等执行。
 *
 * 仅在 rbac_permission 表为空时创建权限记录，避免重复执行覆盖人工修改。
 * 已存在的权限不会被更新（即便 description 变更），保证运行环境稳定。
 */
export const seedRbacPermissions = async (dataSource: DataSource): Promise<void> => {
    const permissionRepo = dataSource.getRepository(RbacPermissionEntity);

    const existingCount = await permissionRepo.count();
    if (existingCount > 0) {
        // 已有权限数据，跳过种子，避免重复插入触发唯一约束冲突
        return;
    }

    const entities = RBAC_PERMISSIONS.map((item) =>
        permissionRepo.create({
            code: item.code,
            name: item.name,
            description: item.description,
            resource: item.resource,
            action: item.action,
        }),
    );

    await permissionRepo.save(entities);
};
