import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiConsumes } from '@nestjs/swagger';
import { FixedAssetsService } from './fixed-assets.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { FileInterceptor } from '@nestjs/platform-express';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy';

/**
 * 固定素材管理控制器（Task 33 SubTask 33.6）
 *
 * 路由前缀：/fixed-assets
 * 与 /assets（动态素材）分离，独立管理预置的固定人物/场景/道具素材。
 *
 * C-01（Task 1.3）：读端点为共享素材库语义；写端点（replace/rollback/
 * updateMeta/remove）全部注入 @CurrentUser 并传入服务层做 owner 复合校验。
 */
@ApiTags('固定素材管理')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('data:own_accounts')
@Controller('fixed-assets')
export class FixedAssetsController {
  constructor(private readonly fixedAssetsService: FixedAssetsService) {}

  @Post('upload')
  @ApiOperation({ summary: '上传固定素材' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 500 * 1024 * 1024 } }))
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthenticatedUser,
    @Query('name') name: string,
    @Query('category') category: string,
    @Query('adaptation') adaptation?: string,
    @Query('tags') tags?: string,
    @Query('description') description?: string,
    @Query('width') width?: string,
    @Query('height') height?: string,
    @Query('duration') duration?: string,
    @Query('sortOrder') sortOrder?: string,
  ) {
    if (!file) {
      throw new BadRequestException('请上传文件');
    }
    if (!name || !category) {
      throw new BadRequestException('name 和 category 不能为空');
    }
    const tagList = tags ? tags.split(',').map((t) => t.trim()).filter(Boolean) : undefined;
    return this.fixedAssetsService.upload(file, user.id, {
      name,
      category,
      adaptation,
      tags: tagList,
      description,
      width: width ? Number(width) : undefined,
      height: height ? Number(height) : undefined,
      duration: duration ? Number(duration) : undefined,
      sortOrder: sortOrder ? Number(sortOrder) : undefined,
    });
  }

  @Get()
  @ApiOperation({ summary: '查询固定素材列表' })
  async list(
    @Query('category') category?: string,
    @Query('adaptation') adaptation?: string,
    @Query('keyword') keyword?: string,
    @Query('isActive') isActive?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.fixedAssetsService.list({
      category,
      adaptation,
      keyword,
      isActive: isActive !== undefined ? isActive === 'true' : undefined,
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 20,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: '获取单个固定素材' })
  async getById(@Param('id') id: string) {
    return this.fixedAssetsService.getById(id);
  }

  @Get(':id/versions')
  @ApiOperation({ summary: '获取版本历史' })
  async getVersions(@Param('id') id: string) {
    return this.fixedAssetsService.getVersions(id);
  }

  @Post(':id/replace')
  @ApiOperation({ summary: '替换素材（创建新版本）' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 500 * 1024 * 1024 } }))
  async replace(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!file) {
      throw new BadRequestException('请上传文件');
    }
    return this.fixedAssetsService.replace(id, file, user);
  }

  @Post(':id/rollback/:versionId')
  @ApiOperation({ summary: '回滚到指定版本' })
  async rollback(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.fixedAssetsService.rollback(id, versionId, user);
  }

  @Put(':id')
  @ApiOperation({ summary: '更新素材元数据' })
  async updateMeta(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: {
      name?: string;
      adaptation?: string;
      description?: string;
      tags?: string[];
      isActive?: boolean;
      sortOrder?: number;
    },
  ) {
    return this.fixedAssetsService.updateMeta(id, user, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: '删除固定素材（含所有版本）' })
  async remove(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    await this.fixedAssetsService.remove(id, user);
    return { success: true };
  }
}