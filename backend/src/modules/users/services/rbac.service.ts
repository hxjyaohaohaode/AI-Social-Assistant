import {
    Injectable,
    NotFoundException,
    ConflictException,
    BadRequestException,
    Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, Not, IsNull } from 'typeorm';
import { RbacRoleEntity } from '../entities/rbac-role.entity';
import { RbacPermissionEntity } from '../entities/rbac-permission.entity';
import { RbacRolePermissionEntity } from '../entities/rbac-role-permission.entity';
import { RbacUserRoleEntity } from '../entities/rbac-user-role.entity';

/**
 * RBAC 权限体系核心服务 — 标准基于角色的访问控制。
 *
 * 设计意图：
 *   1. 与 auth/role.service.ts 共存：本服务基于 rbac_* 关联表实现标准 RBAC，
 *      旧服务基于 roles.permissions JSON 字段实现（向后兼容）
 *   2. 用户权限聚合：getUserPermissions 通过 rbac_user_role + rbac_role_permission
 *      两级关联聚合用户的所有权限代码，支持多角色叠加
 *   3. super_admin 短路：拥有 super_admin 角色的用户直接通过所有权限检查
 *   4. 软删除策略：删除角色使用 TypeORM softDelete，保留 deletedAt 审计痕迹
 *   5. 幂等授权：重复分配角色/权限时跳过，不抛错，便于客户端重试
 *
 * 信息时效：截至 2026-07-19
 */
@Injectable()
export class RbacService {
    private readonly logger = new Logger(RbacService.name);

    constructor(
        @InjectRepository(RbacRoleEntity)
        private readonly roleRepo: Repository<RbacRoleEntity>,
        @InjectRepository(RbacPermissionEntity)
        private readonly permissionRepo: Repository<RbacPermissionEntity>,
        @InjectRepository(RbacRolePermissionEntity)
        private readonly rolePermissionRepo: Repository<RbacRolePermissionEntity>,
        @InjectRepository(RbacUserRoleEntity)
        private readonly userRoleRepo: Repository<RbacUserRoleEntity>,
    ) { }

    // ───── 角色管理 ─────

    /** 创建角色（code 全局唯一，重复时抛 ConflictException） */
    async createRole(name: string, code: string, description?: string): Promise<RbacRoleEntity> {
        const existing = await this.roleRepo.findOne({ where: { code } });
        if (existing) {
            throw new ConflictException(`角色编码 ${code} 已存在`);
        }
        const role = this.roleRepo.create({ name, code, description });
        return this.roleRepo.save(role);
    }

    /** 更新角色（code 不可修改，super_admin 名称不可修改） */
    async updateRole(id: string, data: { name?: string; description?: string }): Promise<RbacRoleEntity> {
        const role = await this.roleRepo.findOne({ where: { id } });
        if (!role) {
            throw new NotFoundException(`角色 ${id} 不存在`);
        }
        if (role.code === 'super_admin' && data.name && data.name !== role.name) {
            throw new BadRequestException('超级管理员角色名称不可修改');
        }
        if (data.name !== undefined) role.name = data.name;
        if (data.description !== undefined) role.description = data.description;
        return this.roleRepo.save(role);
    }

    /** 软删除角色（删除前校验是否仍有用户关联） */
    async deleteRole(id: string): Promise<void> {
        const role = await this.roleRepo.findOne({ where: { id } });
        if (!role) {
            throw new NotFoundException(`角色 ${id} 不存在`);
        }
        if (role.code === 'super_admin') {
            throw new BadRequestException('超级管理员角色不可删除');
        }
        const userCount = await this.userRoleRepo.count({ where: { roleId: id } });
        if (userCount > 0) {
            throw new BadRequestException(`该角色下还有 ${userCount} 个用户，请先移除用户关联`);
        }
        // 软删除角色，同时清理角色-权限关联（关联表无软删除字段，物理删除）
        await this.rolePermissionRepo.delete({ roleId: id });
        await this.roleRepo.softDelete({ id });
    }

    /** 列出所有角色（默认排除已软删除，TypeORM 自动过滤） */
    async listRoles(): Promise<RbacRoleEntity[]> {
        return this.roleRepo.find({ order: { createdAt: 'ASC' } });
    }

    /** 获取角色详情（含权限代码列表） */
    async getRoleDetail(id: string): Promise<{ role: RbacRoleEntity; permissions: string[] }> {
        const role = await this.roleRepo.findOne({ where: { id } });
        if (!role) {
            throw new NotFoundException(`角色 ${id} 不存在`);
        }
        const rolePerms = await this.rolePermissionRepo.find({ where: { roleId: id } });
        const permIds = rolePerms.map((rp) => rp.permissionId);
        const permissions: string[] = [];
        if (permIds.length > 0) {
            const perms = await this.permissionRepo.findBy({ id: In(permIds) });
            permissions.push(...perms.map((p) => p.code));
        }
        return { role, permissions };
    }

    // ───── 用户-角色关联 ─────

    /** 给用户分配角色（幂等：已存在则跳过） */
    async assignRoleToUser(userId: string, roleId: string): Promise<void> {
        const role = await this.roleRepo.findOne({ where: { id: roleId } });
        if (!role) {
            throw new NotFoundException(`角色 ${roleId} 不存在`);
        }
        const existing = await this.userRoleRepo.findOne({ where: { userId, roleId } });
        if (existing) {
            return; // 幂等：已分配则跳过
        }
        await this.userRoleRepo.save(this.userRoleRepo.create({ userId, roleId }));
    }

    /** 撤销用户角色（不存在则静默成功） */
    async revokeRoleFromUser(userId: string, roleId: string): Promise<void> {
        await this.userRoleRepo.delete({ userId, roleId });
    }

    /** 获取用户所有角色（聚合 rbac_user_role 关联） */
    async getUserRoles(userId: string): Promise<RbacRoleEntity[]> {
        const userRoles = await this.userRoleRepo.find({ where: { userId } });
        const roleIds = userRoles.map((ur) => ur.roleId);
        if (roleIds.length === 0) {
            return [];
        }
        return this.roleRepo.findBy({ id: In(roleIds) });
    }

    // ───── 角色-权限关联 ─────

    /** 给角色分配权限（幂等：已存在则跳过） */
    async assignPermissionToRole(roleId: string, permissionKey: string): Promise<void> {
        const role = await this.roleRepo.findOne({ where: { id: roleId } });
        if (!role) {
            throw new NotFoundException(`角色 ${roleId} 不存在`);
        }
        const permission = await this.permissionRepo.findOne({ where: { code: permissionKey } });
        if (!permission) {
            throw new NotFoundException(`权限 ${permissionKey} 不存在`);
        }
        const existing = await this.rolePermissionRepo.findOne({
            where: { roleId, permissionId: permission.id },
        });
        if (existing) {
            return; // 幂等
        }
        await this.rolePermissionRepo.save(
            this.rolePermissionRepo.create({ roleId, permissionId: permission.id }),
        );
    }

    /** 撤销角色权限（不存在则静默成功） */
    async revokePermissionFromRole(roleId: string, permissionKey: string): Promise<void> {
        const permission = await this.permissionRepo.findOne({ where: { code: permissionKey } });
        if (!permission) {
            return;
        }
        await this.rolePermissionRepo.delete({ roleId, permissionId: permission.id });
    }

    /** 批量替换角色的权限集合（用于角色编辑页"保存权限"按钮） */
    async replaceRolePermissions(roleId: string, permissionCodes: string[]): Promise<string[]> {
        const role = await this.roleRepo.findOne({ where: { id: roleId } });
        if (!role) {
            throw new NotFoundException(`角色 ${roleId} 不存在`);
        }
        const perms = await this.permissionRepo.findBy({ code: In(permissionCodes) });
        if (perms.length !== permissionCodes.length) {
            const found = new Set(perms.map((p) => p.code));
            const missing = permissionCodes.filter((c) => !found.has(c));
            throw new BadRequestException(`权限不存在: ${missing.join(', ')}`);
        }
        // 替换策略：先删除旧关联，再插入新关联
        await this.rolePermissionRepo.delete({ roleId });
        if (perms.length === 0) {
            return [];
        }
        const entities = perms.map((p) =>
            this.rolePermissionRepo.create({ roleId, permissionId: p.id }),
        );
        await this.rolePermissionRepo.save(entities);
        return perms.map((p) => p.code);
    }

    // ───── 权限查询与校验 ─────

    /** 列出所有权限目录 */
    async listPermissions(): Promise<RbacPermissionEntity[]> {
        return this.permissionRepo.find({ order: { resource: 'ASC', action: 'ASC' } });
    }

    /**
     * 获取用户所有权限代码（聚合所有角色的权限）。
     * super_admin 角色短路：返回 ['*'] 表示全部权限。
     */
    async getUserPermissions(userId: string): Promise<string[]> {
        const roles = await this.getUserRoles(userId);
        if (roles.length === 0) {
            return [];
        }
        // super_admin 短路
        if (roles.some((r) => r.code === 'super_admin')) {
            return ['*'];
        }
        const roleIds = roles.map((r) => r.id);
        const rolePerms = await this.rolePermissionRepo.find({
            where: { roleId: In(roleIds) },
        });
        const permIds = [...new Set(rolePerms.map((rp) => rp.permissionId))];
        if (permIds.length === 0) {
            return [];
        }
        const perms = await this.permissionRepo.findBy({ id: In(permIds) });
        return [...new Set(perms.map((p) => p.code))];
    }

    /** 检查用户是否拥有某权限（支持 '*' 通配符短路） */
    async hasPermission(userId: string, permissionKey: string): Promise<boolean> {
        const permissions = await this.getUserPermissions(userId);
        if (permissions.includes('*')) {
            return true;
        }
        return permissions.includes(permissionKey);
    }

    /** 批量检查用户权限，返回缺失的权限列表（用于守卫） */
    async getMissingPermissions(userId: string, requiredPermissions: string[]): Promise<string[]> {
        const userPermissions = await this.getUserPermissions(userId);
        if (userPermissions.includes('*')) {
            return [];
        }
        return requiredPermissions.filter((p) => !userPermissions.includes(p));
    }
}
