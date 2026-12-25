import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString, IsObject, IsBoolean, IsNumber, ValidateNested, IsIn } from 'class-validator';
import { Type } from 'class-transformer';

/**
 * 安全审计修复（2026-07-31）：
 *   role 字段从 `@IsString()` 收敛为 `@IsIn(['user', 'assistant', 'system'])`，
 *   防止客户端注入非法角色值绕过 system prompt 构建逻辑或污染上下文。
 * P1 二次收紧（2026-08）：DTO 层保留 system 白名单以兼容存量前端，
 *   但服务端组装最终消息时会剥离所有客户端提供的 system 消息
 *   （见 ChatProxyService.sanitizeClientMessages），system prompt 唯一来源为服务端。
 *
 * 设计意图：
 *   - DeepSeek / OpenAI Chat Completions API 仅支持 user/assistant/system 三种角色
 *   - 任何其他值都会导致 API 报错，或被恶意利用绕过 system prompt（如注入 fake role）
 *   - 类型同步收紧为联合类型，TypeScript 编译期即可发现非法赋值
 *
 * 信息时效：截至 2026-07-31
 * 来源：DeepSeek API https://platform.deepseek.com/api-docs/api/create-chat-completion
 */
export type ChatMessageRole = 'user' | 'assistant' | 'system';

class ChatMessageDto {
  @ApiProperty({
    description: '消息角色（仅允许 user/assistant/system）',
    example: 'user',
    enum: ['user', 'assistant', 'system'],
  })
  @IsIn(['user', 'assistant', 'system'])
  role: ChatMessageRole;

  @ApiProperty({ description: '内容', example: '如何创建内容？' })
  @IsString()
  content: string;
}

class PageDataDto {
  @ApiPropertyOptional({ description: '当前页面路径' })
  @IsOptional()
  @IsString()
  currentPage?: string;

  @ApiPropertyOptional({ description: '页面标题' })
  @IsOptional()
  @IsString()
  pageTitle?: string;

  @ApiPropertyOptional({ description: 'URL查询参数' })
  @IsOptional()
  @IsString()
  urlParams?: string;

  @ApiPropertyOptional({ description: '页面级操作意图，如 "creating_content", "editing_content", "viewing_dashboard"' })
  @IsOptional()
  @IsString()
  pageIntent?: string;

  @ApiPropertyOptional({ description: '当前页面表单/列表数据摘要' })
  @IsOptional()
  @IsString()
  dataSummary?: string;
}

class UserContextDto {
  @ApiPropertyOptional({ description: '用户角色' })
  @IsOptional()
  @IsString()
  userRole?: string;

  @ApiPropertyOptional({ description: '用户显示名称' })
  @IsOptional()
  @IsString()
  userDisplayName?: string;

  @ApiPropertyOptional({ description: '用户ID（后端注入）' })
  @IsOptional()
  @IsString()
  userId?: string;
}

class SystemStateDto {
  @ApiPropertyOptional({ description: 'API密钥配置状态', type: Object })
  @IsOptional()
  @IsObject()
  apiKeysStatus?: Record<string, { configured: boolean; provider: string }>;

  @ApiPropertyOptional({ description: '已绑定账号数量' })
  @IsOptional()
  @IsNumber()
  boundAccountCount?: number;

  @ApiPropertyOptional({ description: '已创建内容数量' })
  @IsOptional()
  @IsNumber()
  contentCount?: number;

  @ApiPropertyOptional({ description: '是否有活跃的采集任务' })
  @IsOptional()
  @IsBoolean()
  hasActiveCollectionTasks?: boolean;

  @ApiPropertyOptional({ description: '是否有排期的发布任务' })
  @IsOptional()
  @IsBoolean()
  hasScheduledPublishes?: boolean;

  @ApiPropertyOptional({ description: '系统配置总览' })
  @IsOptional()
  @IsString()
  systemConfigSummary?: string;

  // 扩展同步字段：覆盖系统全量业务数据，让AI助手具备完整上下文
  @ApiPropertyOptional({ description: '线索总数（未转化）' })
  @IsOptional()
  @IsNumber()
  leadCount?: number;

  @ApiPropertyOptional({ description: '客服未关闭会话数' })
  @IsOptional()
  @IsNumber()
  customerServiceOpenCount?: number;

  @ApiPropertyOptional({ description: '今日待跟进任务数' })
  @IsOptional()
  @IsNumber()
  followUpTodayCount?: number;

  @ApiPropertyOptional({ description: '素材库资源总数' })
  @IsOptional()
  @IsNumber()
  assetCount?: number;

  @ApiPropertyOptional({ description: '选题规划总数' })
  @IsOptional()
  @IsNumber()
  topicCount?: number;

  @ApiPropertyOptional({ description: 'AI 任务进行中数量' })
  @IsOptional()
  @IsNumber()
  aiTaskActiveCount?: number;

  @ApiPropertyOptional({ description: '团队成员数量' })
  @IsOptional()
  @IsNumber()
  teamMemberCount?: number;

  @ApiPropertyOptional({ description: '仪表盘核心指标摘要' })
  @IsOptional()
  @IsString()
  dashboardSummary?: string;
}

class ContextDto {
  @ApiPropertyOptional({ description: '页面信息' })
  @IsOptional()
  @ValidateNested()
  @Type(() => PageDataDto)
  page?: PageDataDto;

  @ApiPropertyOptional({ description: '用户上下文' })
  @IsOptional()
  @ValidateNested()
  @Type(() => UserContextDto)
  user?: UserContextDto;

  @ApiPropertyOptional({ description: '系统状态' })
  @IsOptional()
  @ValidateNested()
  @Type(() => SystemStateDto)
  system?: SystemStateDto;

  // Legacy flat fields for backward compatibility
  @ApiPropertyOptional({ description: '当前页面路径（兼容旧版）' })
  @IsOptional()
  @IsString()
  currentPage?: string;

  @ApiPropertyOptional({ description: '页面标题（兼容旧版）' })
  @IsOptional()
  @IsString()
  pageTitle?: string;

  @ApiPropertyOptional({ description: '用户角色（兼容旧版）' })
  @IsOptional()
  @IsString()
  userRole?: string;

  @ApiPropertyOptional({ description: 'URL参数（兼容旧版）' })
  @IsOptional()
  @IsString()
  urlParams?: string;

  @ApiPropertyOptional({ description: '用户显示名称（兼容旧版）' })
  @IsOptional()
  @IsString()
  userDisplayName?: string;

  @ApiPropertyOptional({ description: 'API密钥配置状态（兼容旧版）', type: Object })
  @IsOptional()
  @IsObject()
  apiKeysStatus?: Record<string, { configured: boolean; provider: string }>;
}

export class ChatProxyDto {
  @ApiProperty({ description: '对话消息列表', type: [ChatMessageDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ChatMessageDto)
  messages: ChatMessageDto[];

  @ApiPropertyOptional({ description: '上下文信息' })
  @IsOptional()
  @ValidateNested()
  @Type(() => ContextDto)
  context?: ContextDto;
}
