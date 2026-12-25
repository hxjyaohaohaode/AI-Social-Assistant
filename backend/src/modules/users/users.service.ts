import { Injectable, NotFoundException, ConflictException, BadRequestException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { UserEntity } from '../../database/entities/user.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { UserRoleEntity } from '../../database/entities/user-role.entity';
import { UpdateUserDto } from './dto/update-user.dto';
import { CreateUserDto } from './dto/create-user.dto';

/**
 * 用户信息响应类型（前端契约）。
 * roles 从 UserRoleEntity[] 映射为 string[]，与 auth.service.ts 的 AuthUserResponse 保持一致。
 * 同时剥离 passwordHash 和 userRoles，防止敏感字段泄露。
 */
export type UserInfoResponse = Omit<UserEntity, 'userRoles' | 'passwordHash'> & { roles: string[] };

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
  ) { }

  /**
   * 将 UserEntity 转换为前端期望的 UserInfoResponse 结构。
   * 将 userRoles: UserRoleEntity[] 映射为 roles: string[]（角色名数组）。
   * 参照 auth.service.ts 的 toAuthUser() 方法，确保前后端 roles 字段类型一致。
   */
  private toUserInfo(user: UserEntity): UserInfoResponse {
    const { passwordHash, userRoles, ...rest } = user;
    return {
      ...rest,
      roles: (userRoles ?? []).map((ur) => ur.role?.name).filter((n): n is string => !!n),
    };
  }

  async create(dto: CreateUserDto): Promise<UserInfoResponse> {
    const bcrypt = require('bcrypt');
    const existingUsername = await this.userRepo.findOne({ where: { username: dto.username } });
    if (existingUsername) {
      throw new ConflictException('用户名已存在');
    }
    const existingEmail = await this.userRepo.findOne({ where: { email: dto.email } });
    if (existingEmail) {
      throw new ConflictException('邮箱已被使用');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = this.userRepo.create({
      username: dto.username,
      email: dto.email,
      passwordHash,
      displayName: dto.displayName || dto.username,
      isActive: true,
    });

    if (dto.roleIds && dto.roleIds.length > 0) {
      const roles = await this.roleRepo.findBy({ id: In(dto.roleIds) });
      user.userRoles = roles.map((role) =>
        Object.assign(new UserRoleEntity(), {
          role,
          assignedBy: 'system',
        }),
      );
    }

    await this.userRepo.save(user);
    return this.toUserInfo(user);
  }

  async findAll(page = 1, limit = 20): Promise<{ items: UserInfoResponse[]; total: number }> {
    try {
      const [items, total] = await this.userRepo.findAndCount({
        relations: ['userRoles', 'userRoles.role'],
        skip: (page - 1) * limit,
        take: limit,
        order: { createdAt: 'DESC' },
      });
      const sanitized = items.map((u) => this.toUserInfo(u));
      return { items: sanitized, total };
    } catch (error) {
      this.logger.error(`查询用户列表失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async findById(id: string): Promise<UserInfoResponse> {
    try {
      const user = await this.userRepo.findOne({
        where: { id },
        relations: ['userRoles', 'userRoles.role'],
      });
      if (!user) {
        throw new NotFoundException(`用户 ${id} 不存在`);
      }
      return this.toUserInfo(user);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询用户详情失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async update(id: string, dto: UpdateUserDto): Promise<UserInfoResponse> {
    try {
      const user = await this.userRepo.findOne({ where: { id }, relations: ['userRoles', 'userRoles.role'] });
      if (!user) {
        throw new NotFoundException(`用户 ${id} 不存在`);
      }
      Object.assign(user, dto);
      await this.userRepo.save(user);
      return this.toUserInfo(user);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`更新用户失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 删除用户（P1 安全加固版）。
   *
   * 加固点：
   * 1. 禁止删除自己（operatorId 与目标一致即拒绝）
   * 2. 目标为最后一名 super_admin 时拒绝（count 查询校验）
   *
   * 取舍说明（refresh token 撤销）：
   * - RefreshTokenBlacklistService 仅提供按 jti 单条撤销能力，jti 无法按 userId 枚举
   *   （JWT 无状态，服务端不保存 jti↔user 映射），因此无法在删除时批量吊销其全部 refresh token。
   * - 保守方案：事务内先做"软隔离"——isActive=false + username/email 加 deleted 前后缀
   *   （唯一索引同时阻止旧用户名/邮箱复用），再物理删除。若物理删除因外键约束失败，
   *   事务整体回滚到原状态；若成功：
   *     · refresh 链路：auth.service.refresh 校验 `!user || !user.isActive` → 已删除/禁用用户无法换新 token；
   *       且用户行被删后 sub 无法命中任何用户 → 同样拒绝
   *     · access 链路：存量 access token 最长存活至自然过期（默认 15 分钟）
   * - 物理删除保留的原因：外键约束未知，贸然改为纯软删会改变所有关联查询语义；
   *   事务包裹 + 先软标记的方式在两种失败路径下都不产生可登录的残留账号。
   */
  async remove(id: string, operatorId?: string): Promise<void> {
    if (operatorId && operatorId === id) {
      throw new BadRequestException('不能删除当前登录账号');
    }
    try {
      const user = await this.userRepo.findOne({
        where: { id },
        relations: ['userRoles', 'userRoles.role'],
      });
      if (!user) {
        throw new NotFoundException(`用户 ${id} 不存在`);
      }

      // 最后一名 super_admin 保护：统计持有 super_admin 角色的活跃用户数
      const isSuperAdmin = (user.userRoles ?? []).some((ur) => ur.role?.code === 'super_admin');
      if (isSuperAdmin) {
        const superAdminCount = await this.countActiveSuperAdmins();
        if (superAdminCount <= 1) {
          throw new BadRequestException('不能删除系统最后一名超级管理员');
        }
      }

      await this.userRepo.manager.transaction(async (em) => {
        const repo = em.getRepository(UserEntity);
        const target = await repo.findOne({ where: { id } });
        if (!target) {
          throw new NotFoundException(`用户 ${id} 不存在`);
        }
        // 软隔离标记（同事务）：防止后续物理删除失败时留下仍可登录的账号
        target.isActive = false;
        target.username = `${target.username}.deleted.${Date.now()}`;
        target.email = `deleted.${Date.now()}.${target.email}`;
        await repo.save(target);
        // 清理角色关联，降低外键约束风险
        await em.getRepository(UserRoleEntity).delete({ userId: id });
        // 物理删除；失败则整个事务回滚（含上面的软标记）
        await repo.remove(target);
      });
    } catch (error) {
      if (error instanceof NotFoundException || error instanceof BadRequestException) throw error;
      this.logger.error(`删除用户失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /** 统计持有 super_admin 角色的活跃用户数量 */
  private async countActiveSuperAdmins(): Promise<number> {
    return this.userRepo
      .createQueryBuilder('user')
      .innerJoin('user.userRoles', 'ur')
      .innerJoin('ur.role', 'role')
      .where('role.code = :code', { code: 'super_admin' })
      .andWhere('user.isActive = :isActive', { isActive: true })
      .getCount();
  }

  async assignRoles(userId: string, roleIds: string[]): Promise<UserInfoResponse> {
    try {
      const user = await this.userRepo.findOne({
        where: { id: userId },
        relations: ['userRoles', 'userRoles.role'],
      });
      if (!user) {
        throw new NotFoundException(`用户 ${userId} 不存在`);
      }

      const roles = await this.roleRepo.findBy({ id: In(roleIds) });
      if (roles.length !== roleIds.length) {
        throw new NotFoundException('部分角色不存在');
      }

      // 替换用户的角色关联（cascade: true 会自动删除旧关联）
      user.userRoles = roles.map((role) =>
        Object.assign(new UserRoleEntity(), {
          user,
          role,
          assignedBy: 'system',
        }),
      );
      await this.userRepo.save(user);
      return this.toUserInfo(user);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`分配角色失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}