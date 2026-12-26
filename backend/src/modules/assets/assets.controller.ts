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
import { AssetsService } from './assets.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { FileInterceptor } from '@nestjs/platform-express';
// 漏洞1修复：导入权限装饰器，为资产接口添加细粒度权限校验
// 设计意图：
//   1. 写操作（上传/创建/更新/回滚）使用 operation:create_content 权限，与 AI 接口对齐
//   2. 删除操作使用 operation:delete_content 权限，仅 admin/super_admin 可执行（符合最小权限原则）
//   3. 查询接口不加装饰器，已认证用户即可查看自己的资产（与既有越权防护逻辑配合）
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

@ApiTags('资产管理')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:assets')
@Controller('assets')
export class AssetsController {
  constructor(private readonly assetsService: AssetsService) { }

  /**
   * 创建文本素材（JSON body）
   *
   * 设计意图：与 POST /assets/upload（multipart 文件上传）互补，
   * 支持 AI 生成的文案等纯文本内容直接存入素材库，无需构造 FormData。
   * 路由不冲突：upload 是 /assets/upload，此接口是 /assets。
   */
  @Post()
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: '创建文本素材（如 AI 生成的文案）' })
  async createTextAsset(
    @Body() body: {
      fileName: string;
      content: string;
      tags?: string[];
      category?: string;
      source?: string;
    },
    @CurrentUser() user: { id: string },
  ) {
    if (!body.fileName || !body.content) {
      throw new BadRequestException('fileName 和 content 不能为空');
    }
    return this.assetsService.createTextAsset(body, user.id);
  }

  @Post('upload')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: '上传资产' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 500 * 1024 * 1024 } }))
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: { id: string },
    @Query('tags') tags?: string,
    @Query('category') category?: string,
    @Query('source') source?: string,
    @Query('sourceTaskId') sourceTaskId?: string,
    @Query('width') width?: string,
    @Query('height') height?: string,
    @Query('duration') duration?: string,
    @Query('autoTag') autoTag?: string,
    @Query('prompt') prompt?: string,
  ) {
    if (!file) {
      throw new BadRequestException('请上传文件');
    }
    const tagList = tags ? tags.split(',').map((t) => t.trim()).filter(Boolean) : undefined;
    // autoTag 字符串转布尔：'true' / '1' 视为 true，其余为 false
    const autoTagBool = autoTag === 'true' || autoTag === '1';
    return this.assetsService.upload(file, user.id, {
      tags: tagList,
      category,
      source,
      sourceTaskId,
      width: width ? Number(width) : undefined,
      height: height ? Number(height) : undefined,
      duration: duration ? Number(duration) : undefined,
      autoTag: autoTagBool,
      prompt,
    });
  }

  @Get()
  @ApiOperation({ summary: '获取资产列表' })
  async findAll(
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @Query('type') type?: string,
    @Query('category') category?: string,
    @Query('keyword') keyword?: string,
    @Query('tags') tags?: string,
  ) {
    // 字段对齐：type 和 category 分别传递，避免 type 被当作 category 过滤
    // tags 为逗号分隔字符串，拆分为数组后传入 service
    const tagList = tags ? tags.split(',').map((t) => t.trim()).filter(Boolean) : undefined;
    return this.assetsService.findAll(Number(page), Number(pageSize), category, type, keyword, tagList);
  }

  @Get('search')
  @ApiOperation({ summary: '搜索资产' })
  async search(
    @Query('keyword') keyword: string,
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @Query('type') type?: string,
  ) {
    return this.assetsService.search(keyword, Number(page), Number(pageSize), type);
  }

  @Get('combinations')
  @ApiOperation({ summary: '获取素材组合预设列表（Task 15 SubTask 15.3）' })
  async findAllCombinations(
    @CurrentUser() user: { id: string },
    @Query('page') page = 1,
    @Query('pageSize') pageSize = 20,
    @Query('keyword') keyword?: string,
  ) {
    return this.assetsService.findAllCombinations(
      user.id,
      Number(page),
      Number(pageSize),
      keyword,
    );
  }

  @Post('combinations')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: '创建素材组合预设（Task 15 SubTask 15.3）' })
  async createCombination(
    @Body() body: {
      name: string;
      description?: string;
      characterAssetId: string;
      sceneAssetId: string;
      propAssetIds?: string[];
      backgroundAssetId?: string;
      musicAssetId?: string;
      tags?: string[];
    },
    @CurrentUser() user: { id: string },
  ) {
    if (!body.name || !body.characterAssetId || !body.sceneAssetId) {
      throw new BadRequestException('name, characterAssetId, sceneAssetId 不能为空');
    }
    return this.assetsService.createCombination(body, user.id);
  }

  @Delete('combinations/:id')
  @RequirePermissions('operation:delete_content')
  @ApiOperation({ summary: '删除素材组合预设（Task 15 SubTask 15.3）' })
  async deleteCombination(@Param('id') id: string) {
    return this.assetsService.deleteCombination(id);
  }

  /**
   * 更新资产标签（Task 15 SubTask 15.2）
   *
   * 设计意图：覆盖式更新，前端标签编辑器保存时调用。
   */
  @Put(':id/tags')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: '更新资产标签（Task 15 SubTask 15.2）' })
  async updateTags(
    @Param('id') id: string,
    @Body() body: { tags: string[] },
  ) {
    if (!Array.isArray(body.tags)) {
      throw new BadRequestException('tags 必须为数组');
    }
    return this.assetsService.updateTags(id, body.tags);
  }

  /**
   * 上传新版本（Task 15 SubTask 15.2 版本管理）
   *
   * 设计意图：保留旧版本，新版本成为当前版本。
   */
  @Post(':id/versions')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: '上传新版本（Task 15 SubTask 15.2）' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 500 * 1024 * 1024 } }))
  async uploadVersion(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: { id: string },
    @Query('tags') tags?: string,
    @Query('category') category?: string,
    @Query('source') source?: string,
    @Query('sourceTaskId') sourceTaskId?: string,
    @Query('width') width?: string,
    @Query('height') height?: string,
    @Query('duration') duration?: string,
    @Query('autoTag') autoTag?: string,
    @Query('prompt') prompt?: string,
  ) {
    if (!file) {
      throw new BadRequestException('请上传文件');
    }
    const tagList = tags ? tags.split(',').map((t) => t.trim()).filter(Boolean) : undefined;
    const autoTagBool = autoTag === 'true' || autoTag === '1';
    return this.assetsService.uploadVersion(id, file, user.id, {
      tags: tagList,
      category,
      source,
      sourceTaskId,
      width: width ? Number(width) : undefined,
      height: height ? Number(height) : undefined,
      duration: duration ? Number(duration) : undefined,
      autoTag: autoTagBool,
      prompt,
    });
  }

  /**
   * 获取版本历史（Task 15 SubTask 15.2）
   */
  @Get(':id/versions')
  @ApiOperation({ summary: '获取版本历史（Task 15 SubTask 15.2）' })
  async getVersions(@Param('id') id: string) {
    return this.assetsService.getVersions(id);
  }

  /**
   * 回滚到指定版本（Task 15 SubTask 15.2）
   */
  @Post(':id/rollback/:versionId')
  @RequirePermissions('operation:create_content')
  @ApiOperation({ summary: '回滚到指定版本（Task 15 SubTask 15.2）' })
  async rollbackVersion(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
  ) {
    return this.assetsService.rollbackVersion(id, versionId);
  }

  @Delete(':id')
  @RequirePermissions('operation:delete_content')
  @ApiOperation({ summary: '删除资产' })
  async remove(@Param('id') id: string) {
    return this.assetsService.remove(id);
  }
}
