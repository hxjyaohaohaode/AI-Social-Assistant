/**
 * 组织架构与跨组织协作前端类型定义。
 *
 * 与后端 organization 模块实体保持一致。
 * 后端来源：
 * - backend/src/modules/organization/entities/organization.entity.ts
 * - backend/src/modules/organization/entities/position.entity.ts
 * - backend/src/modules/organization/entities/collaboration.entity.ts
 */

/** 组织层级（四层结构） */
export type OrgLevel = 'company' | 'department' | 'group' | 'project_team';

/** 数据可见性策略 */
export type DataVisibility = 'self' | 'descendants' | 'ancestors' | 'all';

/** 组织级角色等级 */
export type OrgRoleLevel = 'company_admin' | 'dept_admin' | 'member';

/** 协作类型 */
export type CollaborationType =
  | 'mcn_brand' // MCN 与品牌主
  | 'creator_broker' // 创作者与经纪人
  | 'cross_org_project'; // 跨组织项目

/** 协作状态 */
export type CollaborationStatus =
  | 'pending' // 待接收
  | 'active' // 进行中
  | 'paused' // 已暂停
  | 'completed' // 已完成
  | 'terminated'; // 已终止

/** 协作成员角色 */
export type CollaborationRole = 'owner' | 'admin' | 'member' | 'observer';

/** 共享资源类型 */
export type SharedResourceType =
  | 'content'
  | 'asset'
  | 'account'
  | 'data'
  | 'template';

/**
 * 组织节点信息。
 */
export interface OrganizationInfo {
  id: string;
  tenantId: string;
  parentId: string | null;
  name: string;
  code: string;
  level: OrgLevel;
  path: string;
  description: string | null;
  dataVisibility: DataVisibility;
  leaderId: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  children?: OrganizationInfo[];
}

/**
 * 职位信息。
 */
export interface PositionInfo {
  id: string;
  tenantId: string;
  organizationId: string;
  name: string;
  code: string;
  roleLevel: OrgRoleLevel;
  permissions: string[];
  isManager: boolean;
  sortOrder: number;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * 组织成员关联信息。
 */
export interface OrganizationMemberInfo {
  id: string;
  tenantId: string;
  organizationId: string;
  userId: string;
  positionId: string | null;
  isPrimary: boolean;
  joinedAt: string;
  leftAt: string | null;
  createdAt: string;
  updatedAt: string;
  organization?: OrganizationInfo;
  position?: PositionInfo | null;
}

/**
 * 协作信息。
 */
export interface CollaborationInfo {
  id: string;
  tenantId: string;
  type: CollaborationType;
  name: string;
  description: string | null;
  initiatorTenantId: string;
  receiverTenantId: string;
  status: CollaborationStatus;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * 协作成员信息。
 */
export interface CollaborationMemberInfo {
  id: string;
  collaborationId: string;
  tenantId: string;
  userId: string;
  role: CollaborationRole;
  joinedAt: string;
  leftAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * 共享资源信息。
 */
export interface SharedResourceInfo {
  id: string;
  collaborationId: string;
  resourceType: SharedResourceType;
  resourceId: string;
  resourceName: string;
  sharedByTenantId: string;
  sharedByUserId: string;
  permissions: string[];
  expiresAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * 创建组织节点请求。
 */
export interface CreateOrganizationRequest {
  parentId?: string | null;
  name: string;
  code: string;
  level: OrgLevel;
  description?: string;
  dataVisibility?: DataVisibility;
  leaderId?: string;
  isActive?: boolean;
  sortOrder?: number;
}

/**
 * 更新组织节点请求。
 */
export type UpdateOrganizationRequest = Partial<CreateOrganizationRequest>;

/**
 * 创建职位请求。
 */
export interface CreatePositionRequest {
  organizationId: string;
  name: string;
  code: string;
  roleLevel?: OrgRoleLevel;
  permissions?: string[];
  isManager?: boolean;
  sortOrder?: number;
  description?: string;
}

/**
 * 分配成员请求。
 */
export interface AssignMemberRequest {
  organizationId: string;
  userId: string;
  positionId?: string;
  isPrimary?: boolean;
}

/**
 * 创建协作请求。
 */
export interface CreateCollaborationRequest {
  type: CollaborationType;
  name: string;
  description?: string;
  receiverTenantId: string;
}

/**
 * 创建订阅请求。
 */
export interface CreateSubscriptionRequest {
  planCode: string;
  billingCycle: 'monthly' | 'yearly';
  trialEndAt?: string;
}

/**
 * 组织层级标签映射。
 */
export const ORG_LEVEL_LABELS: Record<OrgLevel, string> = {
  company: '公司',
  department: '部门',
  group: '小组',
  project_team: '项目组',
};

/**
 * 数据可见性标签映射。
 */
export const DATA_VISIBILITY_LABELS: Record<DataVisibility, string> = {
  self: '仅自身',
  descendants: '含子部门',
  ancestors: '含父部门',
  all: '全租户',
};

/**
 * 组织角色等级标签映射。
 */
export const ORG_ROLE_LEVEL_LABELS: Record<OrgRoleLevel, string> = {
  company_admin: '公司管理员',
  dept_admin: '部门管理员',
  member: '普通成员',
};

/**
 * 协作类型标签映射。
 */
export const COLLABORATION_TYPE_LABELS: Record<CollaborationType, string> = {
  mcn_brand: 'MCN-品牌协作',
  creator_broker: '创作者-经纪人',
  cross_org_project: '跨组织项目',
};

/**
 * 协作状态标签映射。
 */
export const COLLABORATION_STATUS_LABELS: Record<CollaborationStatus, string> = {
  pending: '待接收',
  active: '进行中',
  paused: '已暂停',
  completed: '已完成',
  terminated: '已终止',
};

/**
 * 协作成员角色标签映射。
 */
export const COLLABORATION_ROLE_LABELS: Record<CollaborationRole, string> = {
  owner: '拥有者',
  admin: '管理员',
  member: '成员',
  observer: '观察者',
};

/**
 * 共享资源类型标签映射。
 */
export const SHARED_RESOURCE_TYPE_LABELS: Record<SharedResourceType, string> = {
  content: '内容',
  asset: '素材',
  account: '账号',
  data: '数据',
  template: '模板',
};
