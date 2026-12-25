import {
    Injectable,
    NotFoundException,
    ConflictException,
    BadRequestException,
    Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, Not, DataSource } from 'typeorm';
import { RoleEntity } from '../../database/entities/role.entity';
import { PermissionEntity } from '../../database/entities/permission.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { UserRoleEntity } from '../../database/entities/user-role.entity';
import { CreateRoleDto, UpdateRoleDto, UpdateRolePermissionsDto, AssignRoleUsersDto, AssignUserRolesDto } from './dto/role.dto';

/**
 * 角色响应类型（前端契约）。
 */
export interface RoleResponse {
    id: string;
    name: string;
    code: string;
    description: string;
    permissions: string[];
    createdAt: Date;
}

/**
 * 用户简要信息（角色管理用）。
 */
export interface UserBriefResponse {
    id: string;
    username: string;
    email: string;
    displayName: string;
    isActive: boolean;
    roles: string[];
}

/**
 * 角色管理服务 — 提供 RBAC 角色 CRUD、权限分配、用户分配能力。
 *
 * 设计意图：
 * 1. 角色是权限的集合，通过 permissions 字段存储权限代码数组
 * 2. 用户通过 UserRoleEntity 关联到角色（支持审计元数据）
 * 3. super_admin 角色不可删除/修改 code，防止系统锁死
 */
@Injectable()
export class RoleService {
    private readonly logger = new Logger(RoleService.name);

    constructor(
        @InjectRepository(RoleEntity)
        private readonly roleRepo: Repository<RoleEntity>,
        @InjectRepository(PermissionEntity)
        private readonly permissionRepo: Repository<PermissionEntity>,
        @InjectRepository(UserEntity)
        private readonly userRepo: Repository<UserEntity>,
        @InjectRepository(UserRoleEntity)
        private readonly userRoleRepo: Repository<UserRoleEntity>,
        // P1：assignRoleUsers 事务化需要 DataSource
        private readonly dataSource: DataSource,
    ) { }

    private toRoleResponse(role: RoleEntity): RoleResponse {
        return {
            id: role.id,
            name: role.name,
            code: role.code,
            description: role.description ?? '',
            permissions: Array.isArray(role.permissions) ? role.permissions : [],
            createdAt: role.createdAt,
        };
    }

    async findAllRoles(): Promise<RoleResponse[]> {
        const roles = await this.roleRepo.find({ order: { createdAt: 'ASC' } });
        return roles.map((r) => this.toRoleResponse(r));
    }

    async findRoleById(id: string): Promise<RoleResponse> {
        const role = await this.roleRepo.findOne({ where: { id } });
        if (!role) throw new NotFoundException(`角色 ${id} 不存在`);
        return this.toRoleResponse(role);
    }

    async createRole(dto: CreateRoleDto): Promise<RoleResponse> {
        const existing = await this.roleRepo.findOne({ where: { code: dto.code } });
        if (existing) throw new ConflictException(`角色编码 ${dto.code} 已存在`);
        const role = this.roleRepo.create({
            name: dto.name,
            code: dto.code,
            description: dto.description,
            permissions: dto.permissions ?? [],
        });
        await this.roleRepo.save(role);
        return this.toRoleResponse(role);
    }

    async updateRole(id: string, dto: UpdateRoleDto): Promise<RoleResponse> {
        const role = await this.roleRepo.findOne({ where: { id } });
        if (!role) throw new NotFoundException(`角色 ${id} 不存在`);
        if (role.code === 'super_admin' && dto.name) {
            throw new BadRequestException('超级管理员角色名称不可修改');
        }
        if (dto.name !== undefined) role.name = dto.name;
        if (dto.description !== undefined) role.description = dto.description;
        if (dto.permissions !== undefined) role.permissions = dto.permissions;
        await this.roleRepo.save(role);
        return this.toRoleResponse(role);
    }

    async deleteRole(id: string): Promise<void> {
        const role = await this.roleRepo.findOne({ where: { id } });
        if (!role) throw new NotFoundException(`角色 ${id} 不存在`);
        if (role.code === 'super_admin') {
            throw new BadRequestException('超级管理员角色不可删除');
        }
        const userCount = await this.userRoleRepo.count({ where: { roleId: id } });
        if (userCount > 0) {
            throw new BadRequestException(`该角色下还有 ${userCount} 个用户，请先移除用户关联`);
        }
        await this.roleRepo.remove(role);
    }

    async getRolePermissions(id: string): Promise<string[]> {
        const role = await this.roleRepo.findOne({ where: { id } });
        if (!role) throw new NotFoundException(`角色 ${id} 不存在`);
        return Array.isArray(role.permissions) ? role.permissions : [];
    }

    async updateRolePermissions(id: string, dto: UpdateRolePermissionsDto): Promise<string[]> {
        const role = await this.roleRepo.findOne({ where: { id } });
        if (!role) throw new NotFoundException(`角色 ${id} 不存在`);
        role.permissions = dto.permissions;
        await this.roleRepo.save(role);
        return role.permissions;
    }

    async getRoleUsers(id: string): Promise<UserBriefResponse[]> {
        const role = await this.roleRepo.findOne({ where: { id } });
        if (!role) throw new NotFoundException(`角色 ${id} 不存在`);
        // 查询拥有该角色的用户，同时加载用户的所有角色以展示完整角色信息
        const users = await this.userRepo.find({
            relations: ['userRoles', 'userRoles.role'],
            where: { userRoles: { roleId: id } },
        });
        return users.map((u) => this.toUserBrief(u));
    }

    /**
     * 为角色分配用户（全量覆盖语义：操作后该角色的用户列表 = dto.userIds）。
     *
     * P1 修复：
     * 1. 事务化：delete + 循环 insert 包裹在 dataSource.transaction 中，
     *    原实现中途失败会留下"删了旧的、新的没插全"的中间状态
     * 2. 空 userIds 数组直接短路返回——原实现 Not(In([])) 会生成恒真谓词，
     *    把该角色下的全部用户关联清空（越权清空超管的风险点）
     * 3. super_admin 角色保护：若本次操作会导致系统失去最后一名 super_admin 用户，
     *    拒绝执行（400），防止把唯一超管移出后系统锁死
     */
    async assignRoleUsers(id: string, dto: AssignRoleUsersDto, assignedBy: string): Promise<void> {
        const role = await this.roleRepo.findOne({ where: { id } });
        if (!role) throw new NotFoundException(`角色 ${id} 不存在`);

        // super_admin 保护必须先于空数组短路：空数组对 super_admin 意味着"清空全部超管"
        if (role.code === 'super_admin') {
            const userIds = dto.userIds ?? [];
            if (userIds.length === 0) {
                throw new BadRequestException('系统至少需保留一名超级管理员用户，不可清空');
            }
            const keptCount = await this.userRoleRepo.count({
                where: { roleId: id, userId: In(userIds) },
            });
            if (keptCount === 0) {
                throw new BadRequestException('系统至少需保留一名超级管理员用户');
            }
        }

        // 空数组直接短路：不做 Not(In([])) 清空（TypeORM 会将其编译为恒真谓词 → 全量误删）
        if (!dto.userIds || dto.userIds.length === 0) {
            return;
        }

        const users = await this.userRepo.findBy({ id: In(dto.userIds) });
        if (users.length !== dto.userIds.length) {
            throw new NotFoundException('部分用户不存在');
        }

        await this.dataSource.transaction(async (em) => {
            const urRepo = em.getRepository(UserRoleEntity);
            // 移除不再分配的用户
            await urRepo.delete({
                roleId: id,
                userId: Not(In(dto.userIds)),
            });
            // 添加新分配的用户（跳过已存在的）
            for (const userId of dto.userIds) {
                const existing = await urRepo.findOne({ where: { roleId: id, userId } });
                if (!existing) {
                    await urRepo.save(
                        urRepo.create({ roleId: id, userId, assignedBy }),
                    );
                }
            }
        });
    }

    async findAllUsers(page = 1, limit = 20): Promise<{ items: UserBriefResponse[]; total: number }> {
        const [users, total] = await this.userRepo.findAndCount({
            relations: ['userRoles', 'userRoles.role'],
            skip: (page - 1) * limit,
            take: limit,
            order: { createdAt: 'DESC' },
        });
        return { items: users.map((u) => this.toUserBrief(u)), total };
    }

    async assignUserRoles(userId: string, dto: AssignUserRolesDto, assignedBy: string): Promise<UserBriefResponse> {
        const user = await this.userRepo.findOne({
            where: { id: userId },
            relations: ['userRoles', 'userRoles.role'],
        });
        if (!user) throw new NotFoundException(`用户 ${userId} 不存在`);
        const roles = await this.roleRepo.findBy({ id: In(dto.roleIds) });
        if (roles.length !== dto.roleIds.length) {
            throw new NotFoundException('部分角色不存在');
        }
        user.userRoles = roles.map((role) =>
            Object.assign(new UserRoleEntity(), { user, role, assignedBy }),
        );
        await this.userRepo.save(user);
        return this.toUserBrief(user);
    }

    private toUserBrief(user: UserEntity): UserBriefResponse {
        return {
            id: user.id,
            username: user.username,
            email: user.email,
            displayName: user.displayName ?? user.username,
            isActive: user.isActive,
            roles: (user.userRoles ?? [])
                .map((ur) => ur.role?.name)
                .filter((n): n is string => !!n),
        };
    }

    async findAllPermissions(): Promise<PermissionEntity[]> {
        return this.permissionRepo.find({ order: { module: 'ASC', type: 'ASC' } });
    }
}
