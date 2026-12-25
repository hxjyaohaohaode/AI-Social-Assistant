import { IsString, IsOptional } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Refresh Token DTO — P1-08 [BREAKING]: 已废弃,refresh 端点不再接受 body。
 *
 * 设计意图:
 *   - P1-08 起,refresh_token 仅通过 httpOnly cookie 传递,前端无法读取
 *   - refresh 端点签名已移除 @Body() 参数,仅从 cookie 读取 refresh_token
 *   - 此 DTO 保留为空类,避免破坏潜在的旧客户端调用(NestJS 仍会接受空 body)
 *   - 后续版本可完全移除此文件
 *
 * 来源: spec harden-all-audit-findings P1-08 "Requirement: httpOnly Cookie 认证"
 * @deprecated P1-08 起不再使用,refresh 端点仅从 cookie 读取 refresh_token
 */
export class RefreshTokenDto {
  @ApiPropertyOptional({ description: '已废弃:refresh_token 现通过 httpOnly cookie 传递(P1-08)' })
  @IsOptional()
  @IsString()
  refreshToken?: string;
}
