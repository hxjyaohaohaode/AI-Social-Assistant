import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AccountHealthService } from '../services/account-health.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';
import { IsArray, IsString, ArrayNotEmpty } from 'class-validator';

/**
 * 批量诊断请求 DTO
 */
class BatchDiagnoseDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  accountIds: string[];
}

/**
 * 账号健康度诊断控制器（Task 2.3）。
 *
 * 路由前缀：/api/matrix/accounts/:id/health（与 matrix 模块的 /api/matrix 对齐）
 *
 * 注意：matrix 模块已有 GET /api/matrix/accounts/:id/health 端点（infra 健康度），
 *      本模块在同一路径下提供业务健康度诊断能力。
 *      为避免路径冲突，本控制器使用子路径 /api/matrix-monitor/accounts/:id/health
 *      路由前缀通过显式 @Controller('matrix-monitor') 设置。
 *
 * 信息时效：截至 2026-07-18
 */
@ApiTags('账号健康度诊断')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:matrix')
@Controller('matrix-monitor')
export class AccountHealthController {
  constructor(
    private readonly healthService: AccountHealthService,
  ) {}

  @Get('accounts/:id/health')
  @ApiOperation({ summary: '获取账号最新健康度诊断结果' })
  async getHealth(@Param('id') id: string) {
    const latest = await this.healthService.getLatestHealth(id);
    if (!latest) {
      return { message: '暂无诊断记录，请先触发诊断', data: null };
    }
    return latest;
  }

  @Post('accounts/:id/health/diagnose')
  @ApiOperation({ summary: '触发账号健康度诊断' })
  async diagnose(@Param('id') id: string) {
    return this.healthService.diagnoseAccount(id);
  }

  @Get('accounts/:id/health/history')
  @ApiOperation({ summary: '账号健康度历史趋势（最近 30 次）' })
  async getHistory(@Param('id') id: string) {
    return this.healthService.getHealthHistory(id);
  }

  @Post('accounts/batch-diagnose')
  @ApiOperation({ summary: '批量诊断多个账号' })
  async batchDiagnose(@Body() dto: BatchDiagnoseDto) {
    return this.healthService.batchDiagnose(dto.accountIds);
  }
}
