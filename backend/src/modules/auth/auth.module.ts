import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { RoleController } from './role.controller';
import { RbacController } from './rbac.controller';
import { RoleService } from './role.service';
import { PermissionGuard } from './guards/permission.guard';
import { DataScopeHelper } from './helpers/data-scope.helper';
// 漏洞2修复：导入 RefreshTokenBlacklistService，实现 refresh token 轮换与登出撤销
import { RefreshTokenBlacklistService } from './services/refresh-token-blacklist.service';
import { UserEntity } from '../../database/entities/user.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { PermissionEntity } from '../../database/entities/permission.entity';
import { UserRoleEntity } from '../../database/entities/user-role.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserEntity,
      RoleEntity,
      PermissionEntity,
      UserRoleEntity,
    ]),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({}),
  ],
  controllers: [AuthController, RoleController, RbacController],
  providers: [AuthService, JwtStrategy, RoleService, PermissionGuard, DataScopeHelper, RefreshTokenBlacklistService],
  exports: [AuthService, JwtModule, RoleService, PermissionGuard, DataScopeHelper, RefreshTokenBlacklistService],
})
export class AuthModule { }
