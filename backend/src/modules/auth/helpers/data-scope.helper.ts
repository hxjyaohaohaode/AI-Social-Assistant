import { Injectable, Logger } from '@nestjs/common';
import type { SelectQueryBuilder, ObjectLiteral } from 'typeorm';
import type { UserEntity } from '../../../database/entities/user.entity';
import type { RoleEntity } from '../../../database/entities/role.entity';

/**
 * 数据范围类型。
 * - all: 全部数据（管理员）
 * - own: 仅自己创建的数据（普通用户）
 * - team: 团队范围数据（团队管理员）
 */
export type DataScope = 'all' | 'own' | 'team';

/**
 * 数据范围辅助工具 — 根据用户角色自动应用数据过滤。
 *
 * 设计意图：
 * 1. 实现"数据权限"层：控制用户能查看哪些范围的数据
 * 2. 根据用户角色的 data:* 权限自动确定数据范围
 *    - data:all_accounts -> scope = 'all'
 *    - data:team_accounts -> scope = 'team'
 *    - data:own_accounts -> scope = 'own'
 * 3. 通过 applyDataScope 方法将范围过滤注入到 QueryBuilder 中
 *
 * 用法示例：
 *   const scope = dataScopeHelper.resolveDataScope(user);
 *   const qb = repo.createQueryBuilder('entity');
 *   dataScopeHelper.applyDataScope(qb, user.id, scope, 'entity.created_by');
 *
 * 来源：NestJS RBAC 数据权限最佳实践
 */
@Injectable()
export class DataScopeHelper {
    private readonly logger = new Logger(DataScopeHelper.name);

    /**
     * 根据用户角色权限解析数据范围。
     *
     * 优先级：all > team > own
     * 如果用户拥有多个数据权限，取范围最大的。
     */
    resolveDataScope(user: UserEntity): DataScope {
        const permissions = this.extractUserPermissions(user);

        if (permissions.includes('*') || permissions.includes('data:all_accounts')) {
            return 'all';
        }
        if (permissions.includes('data:team_accounts')) {
            return 'team';
        }
        return 'own';
    }

    /**
     * 将数据范围过滤应用到 QueryBuilder。
     *
     * @param qb 目标 QueryBuilder
     * @param userId 当前用户 ID
     * @param scope 数据范围
     * @param ownerIdColumn 创建者 ID 列名（如 'entity.created_by' / 'entity.user_id'）
     * @param teamUserIds 团队成员 ID 列表（scope='team' 时使用，可选）
     *
     * 设计意图：
     * - all: 不添加任何过滤，返回全部数据
     * - own: 过滤 created_by = userId
     * - team: 过滤 created_by IN (teamUserIds)，若未提供 teamUserIds 则降级为 own
     */
    applyDataScope<T extends ObjectLiteral>(
        qb: SelectQueryBuilder<T>,
        userId: string,
        scope: DataScope,
        ownerIdColumn: string,
        teamUserIds?: string[],
    ): void {
        switch (scope) {
            case 'all':
                // 全部数据，不添加过滤
                break;
            case 'team':
                if (teamUserIds && teamUserIds.length > 0) {
                    const userIds = [...teamUserIds, userId];
                    qb.andWhere(`${ownerIdColumn} IN (:...dataScopeUserIds)`, {
                        dataScopeUserIds: userIds,
                    });
                } else {
                    // 未提供团队成员列表，降级为仅自己
                    this.logger.debug(`数据范围 team 降级为 own: 未提供 teamUserIds`);
                    qb.andWhere(`${ownerIdColumn} = :dataScopeUserId`, {
                        dataScopeUserId: userId,
                    });
                }
                break;
            case 'own':
            default:
                qb.andWhere(`${ownerIdColumn} = :dataScopeUserId`, {
                    dataScopeUserId: userId,
                });
                break;
        }
    }

    /**
     * 从用户对象中提取所有权限代码。
     */
    private extractUserPermissions(user: UserEntity): string[] {
        const permissionsSet = new Set<string>();
        const userRoles = user.userRoles;

        if (Array.isArray(userRoles)) {
            for (const ur of userRoles) {
                const role: RoleEntity | undefined = ur.role;
                if (role && Array.isArray(role.permissions)) {
                    for (const p of role.permissions) {
                        if (typeof p === 'string') {
                            permissionsSet.add(p);
                        }
                    }
                }
            }
        }

        return Array.from(permissionsSet);
    }
}
