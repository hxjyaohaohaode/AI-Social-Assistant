import { Controller, Get, Put, Body, UseGuards, BadRequestException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { SettingsService } from './settings.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

@ApiTags('系统配置')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) { }

  @Get('system')
  @ApiOperation({ summary: '获取系统配置' })
  async getSystemSettings() {
    return this.settingsService.getAll();
  }

  @Put('system')
  @ApiOperation({ summary: '保存系统配置' })
  async saveSystemSettings(@Body() data: Record<string, unknown>) {
    // 基本校验：拒绝空请求体
    if (!data || Object.keys(data).length === 0) {
      throw new BadRequestException('配置数据不能为空');
    }
    // 校验值类型：只接受 string/number/boolean
    for (const [key, value] of Object.entries(data)) {
      if (value !== null && value !== undefined && typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        throw new BadRequestException(`配置项 "${key}" 的值类型不支持，仅支持字符串、数字和布尔值`);
      }
    }
    const stringData: Record<string, string> = {};
    for (const [key, value] of Object.entries(data)) {
      stringData[key] = String(value);
    }
    return this.settingsService.saveAll(stringData);
  }
}