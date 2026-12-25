import {
    IsString,
    IsNotEmpty,
    IsEmail,
    MinLength,
    IsArray,
    ArrayMinSize,
    IsOptional,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

/**
 * 内部创建用户 DTO — P0-04 受 sys:user:create 权限保护的内部端点使用。
 *
 * 设计意图：
 * 1. 强制 roleCodes 非空（拒绝"无角色用户"创建），与 P0-04.3 拒绝无角色用户语义一致
 * 2. 密码最小长度 8（与原 RegisterDto 保持一致；管理员重置后用户可自行修改）
 * 3. 字段命名与前端契约对齐（camelCase）
 *
 * 来源：spec.md P0-04 "Requirement: 内部用户创建端点"
 */
export class CreateUserDto {
    @ApiProperty({ description: '用户名' })
    @IsString()
    @IsNotEmpty()
    username: string;

    @ApiProperty({ description: '邮箱' })
    @IsEmail()
    @IsNotEmpty()
    email: string;

    @ApiProperty({ description: '初始密码', minLength: 8 })
    @IsString()
    @MinLength(8)
    password: string;

    @ApiProperty({
        description: '角色 code 列表（不可为空，至少一个）',
        type: [String],
        example: ['operator'],
    })
    @IsArray()
    @ArrayMinSize(1, { message: 'roleCodes is required' })
    @IsString({ each: true })
    roleCodes: string[];

    @ApiProperty({ description: '显示名称', required: false })
    @IsOptional()
    @IsString()
    displayName?: string;
}
