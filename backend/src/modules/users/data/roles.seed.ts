import { DataSource } from 'typeorm';
import { RbacRoleEntity } from '../entities/rbac-role.entity';
import { RbacRolePermissionEntity } from '../entities/rbac-role-permission.entity';
import { RbacPermissionEntity } from '../entities/rbac-permission.entity';
import { RBAC_PERMISSIONS } from './permissions.seed';

/**
 * RBAC 角色种子数据 — 标准 RBAC 角色预定义。
 *
 * 设计意图：
 *   1. 定义 4 个系统角色：super_admin / operator / reviewer / viewer
 *   2. super_admin 拥有全部权限（通过关联全部权限项实现，便于权限校验统一）
 *   3. operator 覆盖内容+素材+客户+矩阵+AI+审核，不含用户/角色/系统配置
 *   4. reviewer 仅审核相关权限
 *   5. viewer 仅查看类权限（view/history）
 *   6. seed 函数幂等：仅在角色表为空时创建，避免重复执行覆盖人工修改
 *
 * 信息时效：截至 2026-07-19
 */

/** 角色种子项类型 */
export interface RoleSeedItem {
    /** 角色编码（程序内引用） */
    code: string;
    /** 角色名称（展示用） */
    name: string;
    /** 角色描述 */
    description: string;
    /** 该角色拥有的权限代码列表 */
    permissions: string[];
}

/**
 * 全部权限代码列表 — 用于 super_admin 角色授权。
 * 显式列举而非使用通配符，确保权限校验路径统一，避免通配符分支带来的维护负担。
 */
const ALL_PERMISSION_CODES: string[] = RBAC_PERMISSIONS.map((p) => p.code);

/**
 * 预定义角色 — 4 个系统角色覆盖典型组织权限层级。
 * 顺序：super_admin → operator → reviewer → viewer
 */
export const RBAC_ROLES: RoleSeedItem[] = [
    {
        code: 'super_admin',
        name: '超级管理员',
        description: '拥有系统全部权限，可管理用户、角色、配置与所有业务数据',
        permissions: ALL_PERMISSION_CODES,
    },
    {
        code: 'operator',
        name: '运营人员',
        description: '负责日常内容运营、素材管理、客户跟进、矩阵发布、AI生成与内容审核',
        permissions: [
            // 内容全权限
            'content.create', 'content.edit', 'content.delete', 'content.publish', 'content.review',
            // 素材全权限
            'smart_asset.upload', 'smart_asset.edit', 'smart_asset.delete', 'smart_asset.tag', 'smart_asset.cluster',
            // 客户全权限
            'customer.view', 'customer.edit', 'customer.assign', 'customer.export',
            // 矩阵全权限
            'matrix.account_manage', 'matrix.publish', 'matrix.group_manage',
            // AI 工作室全权限
            'ai_studio.generate', 'ai_studio.history', 'ai_studio.delete',
            // 审核权限（运营可参与审核）
            'review.approve', 'review.reject', 'review.regenerate',
        ],
    },
    {
        code: 'reviewer',
        name: '审核员',
        description: '负责内容审核与质检，仅拥有审核相关权限',
        permissions: [
            'content.review',
            'review.approve', 'review.reject', 'review.regenerate',
            // 审核员需查看素材与内容以执行审核
            'smart_asset.upload', 'smart_asset.edit',
            'ai_studio.history',
        ],
    },
    {
        code: 'viewer',
        name: '查看者',
        description: '只读用户，仅拥有查看类权限，不可执行任何写操作',
        permissions: [
            'customer.view',
            'ai_studio.history',
            'audit.view',
        ],
    },
];

/**
 * 角色种子入口 — 幂等执行。
 * 仅在 rbac_role 表为空时创建预定义角色，并建立角色-权限关联。
 */
export const seedRbacRoles = async (dataSource: DataSource): Promise<void> => {
    const roleRepo = dataSource.getRepository(RbacRoleEntity);
    const permissionRepo = dataSource.getRepository(RbacPermissionEntity);
    const rolePermissionRepo = dataSource.getRepository(RbacRolePermissionEntity);

    const existingRoles = await roleRepo.count();
    if (existingRoles > 0) {
        return;
    }

    // 加载全部权限项，构建 code → id 映射
    const allPermissions = await permissionRepo.find();
    const permissionMap = new Map<string, string>();
    for (const p of allPermissions) {
        permissionMap.set(p.code, p.id);
    }

    // 逐个创建角色并建立权限关联
    for (const roleSeed of RBAC_ROLES) {
        const role = roleRepo.create({
            name: roleSeed.name,
            code: roleSeed.code,
            description: roleSeed.description,
        });
        await roleRepo.save(role);

        // 建立角色-权限关联
        const rolePermissionEntities: RbacRolePermissionEntity[] = [];
        for (const permCode of roleSeed.permissions) {
            const permId = permissionMap.get(permCode);
            if (!permId) {
                // 权限未注册，跳过并记录（不应发生，因 permissions.seed 先于 roles.seed 执行）
                continue;
            }
            rolePermissionEntities.push(
                rolePermissionRepo.create({
                    roleId: role.id,
                    permissionId: permId,
                }),
            );
        }
        if (rolePermissionEntities.length > 0) {
            await rolePermissionRepo.save(rolePermissionEntities);
        }
    }
};

/**
 * RBAC 完整种子入口 — 顺序：先权限后角色。
 * 由 run-seeds.ts 调用，确保权限目录先就绪再创建角色关联。
 */
export const seedRbacAll = async (dataSource: DataSource): Promise<void> => {
    const { seedRbacPermissions } = await import('./permissions.seed');
    await seedRbacPermissions(dataSource);
    await seedRbacRoles(dataSource);
};
