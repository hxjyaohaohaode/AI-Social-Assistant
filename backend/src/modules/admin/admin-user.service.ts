import {
    Injectable,
    ConflictException,
    NotFoundException,
    BadRequestException,
    Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { UserEntity } from '../../database/entities/user.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { UserRoleEntity } from '../../database/entities/user-role.entity';
import { CreateUserDto } from './dto/create-user.dto';

/**
 * 内部用户创建服务 — P0-04 替代公开注册端点的内部受控入口。
 *
 * 安全策略：
 * 1. 受 sys:user:create 权限保护（由 Controller 装饰器声明，PermissionGuard 校验）
 * 2. 强制 roleCodes 非空（拒绝"无角色用户"创建）
 * 3. 校验所有 roleCodes 必须存在于 RoleEntity 表中，拒绝无效 code
 * 4. bcrypt 哈希密码，成本因子 12（与 super-admin.bootstrap.ts 一致）
 * 5. 通过 userRoles 关联表绑定用户与角色，支持多角色
 *
 * 来源：spec.md P0-04 "Requirement: 内部用户创建端点"
 */
@Injectable()
export class AdminUserService {
    private readonly logger = new Logger(AdminUserService.name);

    /** bcrypt 成本因子，与 super-admin.bootstrap.ts 保持一致 */
    private static readonly BCRYPT_COST = 12;

    constructor(
        @InjectRepository(UserEntity)
        private readonly userRepo: Repository<UserEntity>,
        @InjectRepository(RoleEntity)
        private readonly roleRepo: Repository<RoleEntity>,
    ) {}

    /**
     * 创建用户并绑定角色。
     *
     * 步骤：
     * 1. 校验 username/email 唯一性（提前失败，避免后续回滚）
     * 2. 批量查询 roleCodes 对应的 RoleEntity，缺失任一即抛 400
     * 3. bcrypt 哈希密码（成本因子 12）
     * 4. 通过 userRepo.create 构造用户与 userRoles 关联，一次 save 完成插入
     * 5. 返回剥离 passwordHash 的用户视图
     */
    async createUser(dto: CreateUserDto): Promise<Omit<UserEntity, 'passwordHash'>> {
        await this.assertUserUnique(dto.username, dto.email);

        const roles = await this.resolveRoles(dto.roleCodes);

        const passwordHash = await bcrypt.hash(dto.password, AdminUserService.BCRYPT_COST);

        const user = this.userRepo.create({
            username: dto.username,
            email: dto.email,
            passwordHash,
            displayName: dto.displayName || dto.username,
            isActive: true,
            userRoles: roles.map((role) =>
                Object.assign(new UserRoleEntity(), {
                    role,
                    assignedBy: 'admin',
                }),
            ),
        });

        const saved = await this.userRepo.save(user);

        this.logger.log(
            `admin created user (id=${saved.id}, username=${saved.username}, roleCodes=${dto.roleCodes.join(',')})`,
        );

        const { passwordHash: _omitted, ...userView } = saved;
        return userView;
    }

    /**
     * 校验 username 与 email 唯一性 — 任一冲突抛 409 ConflictException。
     */
    private async assertUserUnique(username: string, email: string): Promise<void> {
        const existing = await this.userRepo.findOne({
            where: [{ username }, { email }],
            select: ['id', 'username', 'email'],
        });
        if (existing) {
            throw new ConflictException('用户名或邮箱已存在');
        }
    }

    /**
     * 批量解析 roleCodes 为 RoleEntity — 任一 code 不存在抛 400 BadRequestException。
     *
     * 设计意图：在哈希密码之前失败，避免无谓的 CPU 消耗。
     */
    private async resolveRoles(roleCodes: string[]): Promise<RoleEntity[]> {
        // 去重，避免同一 code 查询多次
        const uniqueCodes = Array.from(new Set(roleCodes));
        const roles = await this.roleRepo.find({
            where: uniqueCodes.map((code) => ({ code })),
            select: ['id', 'code', 'name'],
        });

        if (roles.length !== uniqueCodes.length) {
            const foundCodes = new Set(roles.map((r) => r.code));
            const invalid = uniqueCodes.filter((c) => !foundCodes.has(c));
            throw new BadRequestException(`invalid role code: ${invalid.join(', ')}`);
        }

        return roles;
    }
}
