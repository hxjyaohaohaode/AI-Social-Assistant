/**
 * 智能素材库控制器
 *
 * 路由前缀：/api/smart-assets（全局前缀 api + 控制器前缀 smart-assets）
 *
 * 路由清单：
 *   1. POST   /upload              上传素材（multipart/form-data）
 *   2. GET    /                    查询素材列表（分页/筛选）
 *   3. GET    /:id                 素材详情
 *   4. PATCH  /:id                 更新素材
 *   5. DELETE /:id                 软删除（放入回收站）
 *   6. POST   /:id/restore         从回收站恢复
 *   7. DELETE /:id/permanent       彻底删除
 *   8. POST   /batch-tags          批量打标签
 *   9. POST   /:id/recognize       触发 AI 识别
 *  10. GET    /:id/tags            查询素材标签
 *  11. POST   /clusters            创建聚类
 *  12. GET    /clusters            查询聚类列表
 *  13. POST   /relations           创建关系
 *  14. GET    /relations           查询关系
 *  15. POST   /semantic-search     语义搜索
 *  16. GET    /recycle-bin         查询回收站
 *  17. DELETE /recycle-bin/:id     彻底删除回收站项
 *  18. POST   /recycle-bin/:id/restore  恢复回收站项
 *
 * 信息时效：截至 2026-07-18
 */
import {
    Controller,
    Get,
    Post,
    Patch,
    Delete,
    Param,
    Query,
    Body,
    UseGuards,
    UseInterceptors,
    UploadedFile,
    Res,
    BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiConsumes, ApiQuery } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { SmartAssetService } from './services/smart-asset.service';
import { AssetBatchService } from './services/asset-batch.service';
import { streamCsvResponse, formatCsvDate } from '../../common/utils/csv-stream.util';
import { UploadAssetDto } from './dto/upload-asset.dto';
import { UpdateAssetDto } from './dto/update-asset.dto';
import { BatchTagDto } from './dto/batch-tag.dto';
import { CreateClusterDto } from './dto/create-cluster.dto';
import { CreateRelationDto } from './dto/create-relation.dto';
import { SemanticSearchDto } from './dto/semantic-search.dto';
import { QueryAssetDto } from './dto/query-asset.dto';

@ApiTags('智能素材库')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('menu:assets')
@Controller('smart-assets')
export class SmartAssetController {
    constructor(
        private readonly smartAssetService: SmartAssetService,
        private readonly assetBatchService: AssetBatchService,
    ) { }

    // ───── 素材 CRUD ─────

    @Post('upload')
    @RequirePermissions('smart_asset.upload')
    @ApiOperation({ summary: '上传素材（multipart/form-data）' })
    @ApiConsumes('multipart/form-data')
    @UseInterceptors(FileInterceptor('file'))
    async upload(
        @UploadedFile() file: Express.Multer.File,
        @Body() body: { type: string; metadata?: string; source?: string },
        @CurrentUser() user: { id: string },
    ) {
        if (!file) throw new BadRequestException('请上传文件');
        if (!body.type || !['image', 'video'].includes(body.type)) {
            throw new BadRequestException('type 必须为 image 或 video');
        }
        const dto = new UploadAssetDto();
        dto.type = body.type as 'image' | 'video';
        dto.source = body.source as 'upload' | 'ai_generated' | 'imported';
        dto.metadata = body.metadata ? this.parseMetadata(body.metadata) : undefined;
        return this.smartAssetService.upload(file, user.id, dto);
    }

    @Get()
    @ApiOperation({ summary: '查询素材列表（支持分页/筛选）' })
    async findAll(@Query() query: QueryAssetDto, @CurrentUser() user: { id: string }) {
        return this.smartAssetService.findAll(query, user.id);
    }

    // 注意：@Get(':id') 已移至所有静态 GET 路由（clusters/relations/recycle-bin）之后，
    // 否则 :id 会捕获 "clusters"/"relations"/"recycle-bin" 导致遮蔽（P1-01 修复）。

    @Patch(':id')
    @RequirePermissions('smart_asset.edit')
    @ApiOperation({ summary: '更新素材' })
    async update(
        @Param('id') id: string,
        @Body() dto: UpdateAssetDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.smartAssetService.update(id, dto, user.id);
    }

    @Delete(':id')
    @RequirePermissions('smart_asset.delete')
    @ApiOperation({ summary: '软删除素材（放入回收站）' })
    async remove(@Param('id') id: string, @CurrentUser() user: { id: string }) {
        return this.smartAssetService.remove(id, user.id);
    }

    @Post(':id/restore')
    @ApiOperation({ summary: '从回收站恢复素材' })
    async restore(@Param('id') id: string, @CurrentUser() user: { id: string }) {
        return this.smartAssetService.restoreByAssetId(id, user.id);
    }

    @Delete(':id/permanent')
    @ApiOperation({ summary: '彻底删除素材' })
    async permanentDelete(@Param('id') id: string, @CurrentUser() user: { id: string }) {
        return this.smartAssetService.permanentDeleteByAssetId(id, user.id);
    }

    // ───── 标签管理 ─────

    @Post('batch-tags')
    @ApiOperation({ summary: '批量打标签' })
    async batchTags(@Body() dto: BatchTagDto, @CurrentUser() user: { id: string }) {
        return this.smartAssetService.batchTags(dto, user.id);
    }

    @Post(':id/recognize')
    @ApiOperation({ summary: '触发 AI 识别（仅本人素材）' })
    async recognize(@Param('id') id: string, @CurrentUser() user: { id: string }) {
        return this.smartAssetService.recognize(id, user.id);
    }

    // ───── Task 2.2：批量操作（H-04；export 置于 :id 之前防遮蔽） ─────

    @Get('export')
    @ApiOperation({ summary: '导出素材元数据 CSV（仅本人素材）' })
    async exportAssets(
        @Query('ids') ids: string | undefined,
        @CurrentUser() user: { id: string },
        @Res() res: Response,
    ) {
        const idList = (ids || '').split(',').map((s) => s.trim()).filter(Boolean);
        const items = await this.assetBatchService.listForExport(idList, user.id);
        streamCsvResponse(res, `smart-assets-${Date.now()}.csv`, ['素材ID', '类型', '文件路径', '来源', '标签', '创建时间'], items.map((a) => [a.id, a.type, a.filePath || '', a.source || '', Array.isArray(a.metadata?.tags) ? (a.metadata.tags as string[]).join(' ') : '', formatCsvDate(a.createdAt)]));
    }

    @Post('batch-delete')
    @RequirePermissions('smart_asset.delete')
    @ApiOperation({ summary: '批量软删除素材（走回收站）' })
    async batchDeleteAssets(
        @Body() body: { ids?: string[] },
        @CurrentUser() user: { id: string },
    ) {
        if (!Array.isArray(body.ids) || body.ids.length === 0) {
            throw new BadRequestException('ids 不能为空');
        }
        return this.assetBatchService.batchDelete(body.ids, user.id);
    }

    // ───── 聚类管理 ─────

    @Post('clusters/:id/batch-add')
    @RequirePermissions('smart_asset.edit')
    @ApiOperation({ summary: '批量添加素材到指定聚类（归属校验 + 幂等关联）' })
    async batchAddToCluster(
        @Param('id') clusterId: string,
        @Body() body: { assetIds?: string[] },
        @CurrentUser() user: { id: string },
    ) {
        if (!Array.isArray(body.assetIds) || body.assetIds.length === 0) {
            throw new BadRequestException('assetIds 不能为空');
        }
        return this.assetBatchService.batchAddToCluster(clusterId, body.assetIds, user.id);
    }
    // ───── 聚类管理 ─────

    @Post('clusters')
    @ApiOperation({ summary: '创建聚类' })
    async createCluster(@Body() dto: CreateClusterDto) {
        return this.smartAssetService.createCluster(dto);
    }

    @Get('clusters')
    @ApiOperation({ summary: '查询聚类列表' })
    @ApiQuery({ name: 'clusterType', required: false, enum: ['person_ip', 'scene_group', 'style_group'] })
    async listClusters(@Query('clusterType') clusterType?: 'person_ip' | 'scene_group' | 'style_group') {
        return this.smartAssetService.listClusters(clusterType);
    }

    // ───── 关系管理 ─────

    @Post('relations')
    @ApiOperation({ summary: '创建关系（两端素材须属于本人）' })
    async createRelation(
        @Body() dto: CreateRelationDto,
        @CurrentUser() user: { id: string },
    ) {
        return this.smartAssetService.createRelation(dto, user.id);
    }

    @Get('relations')
    @ApiOperation({ summary: '查询关系（仅本人素材发起的关系）' })
    @ApiQuery({ name: 'assetId', required: false })
    @ApiQuery({ name: 'relationType', required: false, enum: ['same_person', 'same_scene', 'variant_of', 'prequel_of', 'sequel_of', 'style_of'] })
    async listRelations(
        @CurrentUser() user: { id: string },
        @Query('assetId') assetId?: string,
        @Query('relationType') relationType?: 'same_person' | 'same_scene' | 'variant_of' | 'prequel_of' | 'sequel_of' | 'style_of',
    ) {
        return this.smartAssetService.listRelations(assetId, relationType, user.id);
    }

    // ───── 语义搜索 ─────

    @Post('semantic-search')
    @ApiOperation({ summary: '语义搜索（如"小虎子跑了起来"）' })
    async semanticSearch(@Body() dto: SemanticSearchDto, @CurrentUser() user: { id: string }) {
        return this.smartAssetService.semanticSearch(
            dto.query,
            user.id,
            dto.limit || 10,
            dto.type,
        );
    }

    // ───── 回收站 ─────

    @Get('recycle-bin')
    @ApiOperation({ summary: '查询回收站' })
    @ApiQuery({ name: 'page', required: false })
    @ApiQuery({ name: 'pageSize', required: false })
    async listRecycleBin(
        @CurrentUser() user: { id: string },
        @Query('page') page = 1,
        @Query('pageSize') pageSize = 20,
    ) {
        return this.smartAssetService.listRecycleBin(user.id, Number(page), Number(pageSize));
    }

    @Delete('recycle-bin/:id')
    @ApiOperation({ summary: '彻底删除回收站项' })
    async deleteRecycleItem(@Param('id') id: string, @CurrentUser() user: { id: string }) {
        return this.smartAssetService.permanentDelete(id, user.id);
    }

    @Post('recycle-bin/:id/restore')
    @ApiOperation({ summary: '恢复回收站项' })
    async restoreRecycleItem(@Param('id') id: string, @CurrentUser() user: { id: string }) {
        return this.smartAssetService.restore(id, user.id);
    }

    // ───── 素材详情（参数路由，必须放在所有静态 GET 路由之后） ─────

    @Get(':id')
    @ApiOperation({ summary: '素材详情（仅本人素材）' })
    async findOne(@Param('id') id: string, @CurrentUser() user: { id: string }) {
        return this.smartAssetService.findOne(id, user.id);
    }

    @Get(':id/tags')
    @ApiOperation({ summary: '查询素材标签（仅本人素材）' })
    async getTags(@Param('id') id: string, @CurrentUser() user: { id: string }) {
        return this.smartAssetService.getTags(id, user.id);
    }

    // ───── 辅助方法 ─────

    /** 解析 metadata 字段（兼容 JSON 字符串与对象） */
    private parseMetadata(metadata: string): Record<string, unknown> {
        try {
            return JSON.parse(metadata);
        } catch {
            throw new BadRequestException('metadata 必须为有效的 JSON 字符串');
        }
    }
}
