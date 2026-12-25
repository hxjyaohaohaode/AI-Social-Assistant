import { IsString, IsBoolean, IsOptional, MaxLength } from 'class-validator';

/**
 * Coze 工作流搜索相关 DTO
 *
 * 设计意图：
 *   1. 小红书 / 抖音 / 网络热点三个工作流的输出结构经 Coze 工作流编排后归一化为统一类型
 *   2. 字段命名与前端 frontend/src/services/sprite-assistant.ts 中 SearchResult 保持一致
 *   3. 前后端类型契约通过此接口固化，避免字段名漂移
 *
 * 迁移说明（2026-07-18）：
 *   - 本文件由原 backend/src/modules/coze/dto/coze-config.dto.ts 与 search-result.dto.ts 合并而来
 *   - 类名与字段保持不变，仅迁移位置
 *
 * 信息来源：任务规格书 SubTask 10.4 / 10.6
 */

// -------------------- 搜索结果类型 --------------------

export type CozePlatform = 'xiaohongshu' | 'douyin' | 'web';

export interface SearchResult {
  /** 平台内内容唯一标识，用于去重 */
  id: string;
  /** 来源平台 */
  platform: CozePlatform;
  /** 内容标题（无标题时回退为正文前 40 字） */
  title: string;
  /** 作者名称 */
  author: string;
  /** 内容正文 / 描述 */
  content: string;
  /** 点赞数 */
  likes: number;
  /** 评论数 */
  comments: number;
  /** 转发数（部分平台不返回） */
  shares?: number;
  /** 收藏数（部分平台不返回） */
  saves?: number;
  /** 发布时间 ISO 字符串 */
  publishedAt: string;
  /** 原文链接 */
  url: string;
  /** 封面图链接 */
  thumbnail?: string;
  /** 话题标签 */
  tags?: string[];
}

/**
 * 多平台并行搜索结果：按平台分组的搜索结果
 */
export type MultiPlatformSearchResult = Record<CozePlatform, SearchResult[]>;

/**
 * 平台搜索请求参数
 */
export interface PlatformSearchParams {
  /** 搜索关键词 */
  query: string;
  /** 单平台最大返回条数，默认 20 */
  limit?: number;
}

/**
 * 多平台并行搜索请求参数
 */
export interface MultiPlatformSearchParams {
  query: string;
  /** 目标平台列表，至少一个 */
  platforms: CozePlatform[];
  limit?: number;
}

// -------------------- 配置 DTO --------------------

/**
 * Coze 配置更新 DTO
 *
 * 设计意图：
 *   1. 通过 class-validator 在 Pipe 阶段完成校验，避免脏数据进入 Service
 *   2. token 字段允许空串，表示不更新（避免前端回显时空字段覆盖原值）
 *   3. 工作流 ID 必须为非空字符串（启用 Coze 时）
 */
export class UpdateCozeConfigDto {
  @IsOptional()
  @IsString()
  @MaxLength(512)
  /** Coze 个人访问令牌（PAT），留空表示不更新 */
  apiToken?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  xiaohongshuWorkflowId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  douyinWorkflowId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  webHotspotWorkflowId?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

/**
 * Coze 配置响应 DTO（脱敏后返回前端）
 *
 * 设计意图：apiToken 永远不返回明文，仅返回掩码（如 "pat_abc****xyz"），
 *           避免前端缓存或日志泄露凭据。
 */
export class CozeConfigResponseDto {
  enabled: boolean;
  xiaohongshuWorkflowId: string;
  douyinWorkflowId: string;
  webHotspotWorkflowId: string;
  /** 掩码后的 token，仅用于前端回显判断是否已配置 */
  apiTokenMasked: string;
  /** 是否已配置 token（前端据此决定是否显示"已配置"标签） */
  hasToken: boolean;
  createdAt: Date;
  updatedAt: Date;
}
