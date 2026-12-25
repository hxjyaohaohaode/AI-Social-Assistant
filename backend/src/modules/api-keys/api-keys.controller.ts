import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  UseInterceptors,
  ClassSerializerInterceptor,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { ApiKeysService } from './api-keys.service';
import { CreateApiKeyDto } from './dto/create-api-key.dto';
import { UpdateApiKeyDto } from './dto/update-api-key.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 安全审计修复（2026-07-31）：
 *   类级启用 ClassSerializerInterceptor，让 ApiKeyEntity.encryptedKey 上的 @Exclude() 生效。
 *
 * 设计意图：
 *   - 项目 main.ts 未全局启用 ClassSerializerInterceptor，故在此处显式启用
 *   - ClassSerializerInterceptor 在数据流回客户端前序列化实例，自动剔除 @Exclude 字段
 *   - 全局 TransformInterceptor 包装 {code,message,data} 与本拦截器可正常叠加：
 *     本拦截器先剔除密文，TransformInterceptor 再包装响应壳
 *
 * 安全保证：
 *   - findAll/update 返回的 ApiKeyEntity 实例自动剥离 encryptedKey
 *   - create 返回的实体同样剥离，避免创建后立即泄露密文
 *   - getDecryptedKey 是内部方法（仅 service 内使用），不通过 controller 暴露
 */
@ApiTags('API密钥管理')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@UseInterceptors(ClassSerializerInterceptor)
@RequirePermissions('api-keys:manage')
@Controller('api-keys')
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) { }

  @Get()
  @ApiOperation({ summary: '获取API Key列表' })
  async findAll(
    @Query('page') page = 1,
    @Query('limit') limit = 20,
  ) {
    return this.apiKeysService.findAll(Number(page), Number(limit));
  }

  @Post()
  @ApiOperation({ summary: '创建API Key' })
  async create(
    @Body() dto: CreateApiKeyDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.apiKeysService.create(dto, user.id);
  }

  @Post('batch-import')
  @ApiOperation({ summary: '批量导入 API Key（每行一条，支持 key / key:secret / key,label）' })
  async batchImport(
    @Body() body: { provider?: string; content?: string },
    @CurrentUser() user: { id: string },
  ) {
    if (!body.provider) {
      throw new BadRequestException('provider 不能为空');
    }
    if (!body.content || !body.content.trim()) {
      throw new BadRequestException('content 不能为空');
    }
    return this.apiKeysService.batchImport(body.provider, body.content, user.id);
  }
  @Put(':id')
  @ApiOperation({ summary: '更新API Key' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateApiKeyDto,
  ) {
    return this.apiKeysService.update(id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: '删除API Key' })
  async remove(@Param('id') id: string) {
    return this.apiKeysService.remove(id);
  }

  @Get('providers')
  @ApiOperation({ summary: '获取支持的AI Provider信息' })
  getProviders() {
    return this.apiKeysService.getProviders();
  }

  @Post(':id/test')
  @ApiOperation({ summary: '测试API Key连接' })
  async testConnection(@Param('id') id: string) {
    return this.apiKeysService.testConnection(id);
  }
}
