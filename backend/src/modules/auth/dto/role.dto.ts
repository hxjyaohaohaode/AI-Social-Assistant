import { IsString, IsNotEmpty, IsOptional, MaxLength, IsArray, IsUUID } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * 创建角色 DTO。
 */
export class CreateRoleDto {
  @ApiProperty({ description: '角色名称', example: '运营经理' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  name: string;

  @ApiProperty({ description: '角色编码（唯一）', example: 'operator' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  code: string;

  @ApiPropertyOptional({ description: '角色描述' })
  @IsString()
  @IsOptional()
  @MaxLength(200)
  description?: string;

  @ApiPropertyOptional({ description: '权限代码列表', type: [String], example: ['menu:dashboard', 'operation:create_content'] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  permissions?: string[];
}

/**
 * 更新角色 DTO。
 * code 字段不可更新（角色编码创建后固定）。
 */
export class UpdateRoleDto {
  @ApiPropertyOptional({ description: '角色名称' })
  @IsString()
  @IsOptional()
  @MaxLength(50)
  name?: string;

  @ApiPropertyOptional({ description: '角色描述' })
  @IsString()
  @IsOptional()
  @MaxLength(200)
  description?: string;

  @ApiPropertyOptional({ description: '权限代码列表', type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  permissions?: string[];
}

/**
 * 更新角色权限 DTO。
 */
export class UpdateRolePermissionsDto {
  @ApiProperty({ description: '权限代码列表', type: [String], example: ['menu:dashboard', 'menu:ai_studio'] })
  @IsArray()
  @IsString({ each: true })
  permissions: string[];
}

/**
 * 分配用户到角色 DTO。
 */
export class AssignRoleUsersDto {
  @ApiProperty({ description: '用户 ID 列表', type: [String] })
  @IsArray()
  @IsUUID('4', { each: true })
  userIds: string[];
}

/**
 * 分配角色给用户 DTO。
 */
export class AssignUserRolesDto {
  @ApiProperty({ description: '角色 ID 列表', type: [String] })
  @IsArray()
  @IsUUID('4', { each: true })
  roleIds: string[];
}
