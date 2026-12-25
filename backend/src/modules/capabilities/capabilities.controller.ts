import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CapabilitiesService, CapabilitiesResponse } from './capabilities.service';

/**
 * CapabilitiesController — 平台能力注册表查询端点。
 *
 * 设计意图（spec deep-harden-fallback-matrix Task 2.1）：
 *   前端启动时拉取一次能力表，对 available=false 的入口在渲染层
 *   禁用并标注"该能力暂未开放（原因）"，替代点击后 501/异常。
 *
 * 权限：登录即可访问。PermissionGuard 为 fail-closed（无元数据即 403），
 * 故显式声明基线权限码 data:own_accounts —— 该码为全部预定义角色
 * （admin/operator/editor/analyst/viewer）共同拥有的最宽权限，
 * 见 database/seeds/roles.seed.ts:96/119/137/153（"基线已认证权限"）。
 *
 * 信息时效：截至 2026-08-14
 */
@ApiTags('平台能力注册表')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('data:own_accounts')
@Controller('capabilities')
export class CapabilitiesController {
  constructor(private readonly capabilitiesService: CapabilitiesService) {}

  @Get()
  @ApiOperation({ summary: '查询平台能力注册表（各平台 OAuth/发布/搜索/余额等真实能力）' })
  @ApiResponse({ status: 200, description: '能力注册表聚合结果' })
  getCapabilities(): CapabilitiesResponse {
    return this.capabilitiesService.getCapabilities();
  }
}
