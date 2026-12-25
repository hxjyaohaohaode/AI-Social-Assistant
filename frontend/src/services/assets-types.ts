/**
 * assets 模块类型定义
 *
 * 设计意图：将原 assets.ts 中的所有 interface/type 抽离到本文件，
 * 由 assets.ts 通过 `export *` re-export，保证调用方零变更。
 * 子模块（assets-crud / assets-version / assets-combination / assets-fixed）
 * 通过 `import type { ... } from './assets-types'` 引用类型。
 */

export interface Asset {
  id: string;
  fileName: string;
  fileType: string;
  mimeType: string;
  fileSize: number;
  storagePath: string;
  url: string;
  thumbnailUrl?: string;
  tags: string[];
  category?: string;
  width?: number;
  height?: number;
  duration?: number;
  source?: string;
  sourceTaskId?: string;
  uploadedBy?: string;
  createdAt: string;
  /** 版本号（Task 15 SubTask 15.2） */
  version?: number;
  /** 父资产 ID（同源多版本关联），null 表示这是一条"主版本" */
  parentAssetId?: string | null;
  /** 是否为当前版本（同一 parentAssetId 下仅一条为 true） */
  isCurrent?: boolean;
}

/**
 * 素材组合预设（Task 15 SubTask 15.3）
 *
 * 设计意图：保存用户常用的"人物+场景+道具+背景+音乐"组合，
 * 便于 AI 创作时一键调用，避免每次重复选择。
 */
export interface AssetCombination {
  id: string;
  name: string;
  description?: string | null;
  characterAssetId: string;
  sceneAssetId: string;
  propAssetIds?: string[];
  backgroundAssetId?: string | null;
  musicAssetId?: string | null;
  tags?: string[];
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssetListParams {
  page?: number;
  pageSize?: number;
  type?: string;
  category?: string;
  keyword?: string;
  tags?: string[];
}

export interface UploadAssetOptions {
  /** 标签列表（后端通过 query 参数 tags=a,b,c 接收） */
  tags?: string[];
  /** 分类（后端通过 query 参数 category 接收） */
  category?: string;
  /** 来源标识，如 'ai-studio/image' / 'ai-studio/video' */
  source?: string;
  /** 关联的 AI 任务 ID */
  sourceTaskId?: string;
  /** 图片宽度（像素） */
  width?: number;
  /** 图片高度（像素） */
  height?: number;
  /** 视频时长（秒） */
  duration?: number;
  /** 是否启用自动打标签（后端基于 prompt 关键词字典匹配） */
  autoTag?: boolean;
  /** 生成时的提示词，用于 autoTag 匹配 */
  prompt?: string;
}

export interface CreateTextAssetParams {
  /** 素材文件名（建议带 .txt 后缀） */
  fileName: string;
  /** 文本内容 */
  content: string;
  /** 标签列表 */
  tags?: string[];
  /** 分类 */
  category?: string;
  /** 来源标识 */
  source?: string;
}

export interface AssetCombinationListParams {
  page?: number;
  pageSize?: number;
  keyword?: string;
}

export interface CreateAssetCombinationParams {
  name: string;
  description?: string;
  characterAssetId: string;
  sceneAssetId: string;
  propAssetIds?: string[];
  backgroundAssetId?: string;
  musicAssetId?: string;
  tags?: string[];
}

/**
 * 固定素材接口类型
 *
 * 与 Asset（动态素材）的区别：FixedAsset 是预置的固定人物/场景/道具，
 * 按适应情况（adaptation）分类，支持上传/替换/版本管理。
 */
export interface FixedAsset {
  id: string;
  name: string;
  /** 大类：character / scene / prop / background / music */
  category: string;
  /** 适应情况子分类 */
  adaptation?: string;
  fileType: string;
  mimeType?: string;
  fileSize?: number;
  storagePath: string;
  url: string;
  thumbnailUrl?: string;
  tags: string[];
  width?: number;
  height?: number;
  duration?: number;
  description?: string;
  version: number;
  parentId?: string | null;
  isCurrent: boolean;
  isActive: boolean;
  sortOrder: number;
  uploadedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FixedAssetListParams {
  category?: string;
  adaptation?: string;
  keyword?: string;
  isActive?: boolean;
  page?: number;
  pageSize?: number;
}

export interface UploadFixedAssetOptions {
  name: string;
  category: string;
  adaptation?: string;
  tags?: string[];
  description?: string;
  width?: number;
  height?: number;
  duration?: number;
  sortOrder?: number;
}
