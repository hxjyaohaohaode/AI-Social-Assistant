import {
  Controller,
  Get,
  Post,
  Query,
  UseGuards,
  Res,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery, ApiConsumes, ApiBody } from '@nestjs/swagger';
import type { Response } from 'express';
import { DataExportService } from '../services/data-export.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';
import { ExportFilters, ExportFormat } from '../services/export.types';

/**
 * 数据导出控制器（Task 3.2）。
 *
 * 路由前缀：/api/export
 * 全部接口需 JWT 认证
 *   - 审计日志导出：需 audit.export 角色
 *   - 全量备份/恢复：需 admin 角色
 *
 * 响应规范：
 *   - 所有导出接口设置 Content-Type: application/octet-stream
 *   - Content-Disposition: attachment; filename="xxx.csv|xlsx|json"
 *   - 失败返回 500 + JSON 错误体
 *
 * 信息时效：截至 2026-07-18
 */
@ApiTags('数据导出')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@RequirePermissions('analytics:view')
@Controller('export')
export class DataExportController {
  constructor(private readonly exportService: DataExportService) {}

  // ============ 业务数据导出 ============

  @Get('topics')
  @ApiOperation({ summary: '导出选题（CSV/Excel）' })
  @ApiQuery({ name: 'format', required: false, enum: ['csv', 'xlsx'] })
  @ApiQuery({ name: 'platform', required: false })
  @ApiQuery({ name: 'status', required: false })
  @ApiQuery({ name: 'keyword', required: false })
  @ApiQuery({ name: 'startDate', required: false })
  @ApiQuery({ name: 'endDate', required: false })
  @ApiQuery({ name: 'limit', required: false })
  async exportTopics(@Query() query: Record<string, string>, @Res() res: Response) {
    await this.streamExportResult(res, () => this.exportService.exportTopics(this.parseFilters(query)));
  }

  @Get('contents')
  @ApiOperation({ summary: '导出内容（CSV/Excel）' })
  async exportContents(@Query() query: Record<string, string>, @Res() res: Response) {
    await this.streamExportResult(res, () => this.exportService.exportContents(this.parseFilters(query)));
  }

  @Get('leads')
  @ApiOperation({ summary: '导出线索（CSV/Excel）' })
  async exportLeads(@Query() query: Record<string, string>, @Res() res: Response) {
    await this.streamExportResult(res, () => this.exportService.exportLeads(this.parseFilters(query)));
  }

  @Get('dashboard')
  @ApiOperation({ summary: '导出数据看板（CSV/Excel）' })
  async exportDashboard(@Query() query: Record<string, string>, @Res() res: Response) {
    await this.streamExportResult(res, () => this.exportService.exportDashboard(this.parseFilters(query)));
  }

  @Get('ai-generations')
  @ApiOperation({ summary: '导出 AI 生成内容（CSV/Excel）' })
  async exportAIGenerations(@Query() query: Record<string, string>, @Res() res: Response) {
    await this.streamExportResult(
      res,
      () => this.exportService.exportAIGenerations(this.parseFilters(query)),
    );
  }

  @Get('audit-logs')
  @ApiOperation({ summary: '导出审计日志（需 audit.export 权限）' })
  @Roles('admin', 'audit_exporter')
  async exportAuditLogs(@Query() query: Record<string, string>, @Res() res: Response) {
    await this.streamExportResult(
      res,
      () => this.exportService.exportAuditLogs(this.parseFilters(query)),
    );
  }

  // ============ 全量备份与恢复 ============

  @Get('full-backup')
  @ApiOperation({ summary: '全量备份（管理员，JSON 格式）' })
  @Roles('admin')
  async exportFullBackup(@Res() res: Response) {
    await this.streamExportResult(res, () => this.exportService.exportFullBackup());
  }

  @Post('import-backup')
  @ApiOperation({ summary: '恢复备份（管理员，上传 JSON 文件）' })
  @Roles('admin')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 100 * 1024 * 1024 } }))
  async importBackup(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('请上传备份文件（字段名 file）');
    }
    if (!file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('上传文件为空');
    }
    return this.exportService.importBackup(file.buffer);
  }

  // ============ 私有：响应流式输出 ============

  /**
   * 统一处理导出结果：设置响应头并写入 Buffer。
   * 失败时返回 500 + JSON 错误体（避免直接抛异常导致响应头丢失）。
   */
  private async streamExportResult(
    res: Response,
    exporter: () => Promise<{
      buffer: Buffer;
      filename: string;
      mimeType: string;
      extension: string;
    }>,
  ): Promise<void> {
    try {
      const result = await exporter();
      const fullFilename = `${result.filename}.${result.extension}`;
      res.set({
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(fullFilename)}"; filename*=UTF-8''${encodeURIComponent(fullFilename)}`,
        'Content-Length': result.buffer.length.toString(),
        // 暴露 Content-Disposition 让前端能读取文件名
        'Access-Control-Expose-Headers': 'Content-Disposition',
      });
      res.send(result.buffer);
    } catch (error) {
      res.status(500).json({
        code: 500,
        message: (error as Error).message,
        data: null,
      });
    }
  }

  /** 解析查询参数为 ExportFilters */
  private parseFilters(query: Record<string, string>): ExportFilters {
    const format = (query.format as ExportFormat) === 'csv' ? 'csv' : 'xlsx';
    const limit = query.limit ? Number(query.limit) : undefined;
    return {
      format,
      startDate: query.startDate,
      endDate: query.endDate,
      platform: query.platform,
      accountId: query.accountId,
      contentId: query.contentId,
      userId: query.userId,
      keyword: query.keyword,
      status: query.status,
      limit: limit !== undefined && Number.isFinite(limit) ? limit : undefined,
    };
  }
}
