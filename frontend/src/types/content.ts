export type ContentType = 'article' | 'image' | 'video' | 'mixed';

export type ContentStatus = 'draft' | 'pending_review' | 'published' | 'archived';

export interface Content {
  id: string;
  title: string;
  body?: string;
  contentType: ContentType;
  status: ContentStatus;
  platform?: string;
  hashtags?: string[];
  coverText?: string;
  metadata?: Record<string, unknown>;
  createdBy?: string;
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
  /** 当前版本号（来自最新 ContentVersion，由后端在详情接口附加） */
  version?: number;
  /** 统计字段（来自 ContentStat 关联，由后端在详情接口平铺） */
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  engagementRate?: number;
}

export interface ContentVersion {
  id: string;
  contentId: string;
  versionNumber: number;
  title?: string;
  body?: string;
  hashtags?: string[];
  coverText?: string;
  changeSummary?: string;
  createdBy?: string;
  createdAt: string;
}

export interface ContentStat {
  id?: string;
  contentId: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  engagementRate?: number;
  completionRate?: number;
  lastCollectedAt?: string;
  updatedAt?: string;
}

export interface ContentReview {
  id: string;
  contentId: string;
  reviewType?: 'auto' | 'manual';
  platform?: string;
  checkResult?: Record<string, unknown>;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface ContentListParams {
  page?: number;
  pageSize?: number;
  status?: ContentStatus;
  contentType?: ContentType;
  keyword?: string;
  platform?: string;
  startDate?: string;
  endDate?: string;
}

export interface ContentCreateParams {
  title: string;
  body?: string;
  contentType: ContentType;
  platform?: string;
  hashtags?: string[];
  coverText?: string;
  /**
   * 关联选题 ID（对齐后端 CreateContentDto.topicId）。
   * 后端 content.service.create 依据此字段回写选题状态为 in_progress（Task 4.1 主闭环：
   * 选题→创作血缘引用）；从选题规划页跳转创建内容时必传。
   */
  topicId?: string;
  metadata?: Record<string, unknown>;
}
