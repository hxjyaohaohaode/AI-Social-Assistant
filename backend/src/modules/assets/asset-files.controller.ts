import { Controller, Get, NotFoundException, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import type { Response } from 'express';
import { pipeline } from 'node:stream/promises';
import { Repository } from 'typeorm';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AssetEntity } from '../../database/entities/asset.entity';
import { FixedAssetEntity } from '../../database/entities/fixed-asset.entity';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { MinioClientService } from './minio-client.service';

const inlineTypes = new Set([
  'text/plain', 'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'video/mp4', 'video/quicktime', 'audio/mpeg', 'audio/wav', 'audio/ogg',
]);

// 私有 MinIO 仅在内网可达。两类素材分别沿用所在素材库的读取权限，
// 严格按数据库中的存储路径读取，不能将任意请求参数转发到对象存储。
@ApiTags('素材文件')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('asset-files')
export class AssetFilesController {
  constructor(
    @InjectRepository(AssetEntity) private readonly assets: Repository<AssetEntity>,
    @InjectRepository(FixedAssetEntity) private readonly fixed: Repository<FixedAssetEntity>,
    private readonly minio: MinioClientService,
  ) {}

  @Get('library')
  @RequirePermissions('menu:assets')
  @ApiOperation({ summary: '读取素材库文件' })
  async libraryFile(@Query('key') key: string, @Res() res: Response) {
    this.checkKey(key);
    const file = await this.assets.findOneBy({ storagePath: key });
    await this.send(file, res);
  }

  @Get('fixed')
  @RequirePermissions('data:own_accounts')
  @ApiOperation({ summary: '读取固定素材文件' })
  async fixedFile(@Query('key') key: string, @Res() res: Response) {
    this.checkKey(key);
    const file = await this.fixed.findOneBy({ storagePath: key, isActive: true });
    await this.send(file, res);
  }

  private checkKey(key: string) {
    if (!this.minio.proxyDownloads || typeof key !== 'string' || !key.trim() || key.length > 1024) {
      throw new NotFoundException('素材不存在');
    }
  }

  private async send(file: AssetEntity | FixedAssetEntity | null, res: Response) {
    if (!file) throw new NotFoundException('素材不存在');
    const stream = await this.minio.openStream(file.storagePath).catch((error) => {
      if (error.code === 'NoSuchKey') throw new NotFoundException('文件不存在');
      throw error;
    });
    const inline = inlineTypes.has(file.mimeType);
    res.set({
      'Content-Type': inline ? file.mimeType : 'application/octet-stream',
      'Content-Disposition': inline ? 'inline' : 'attachment',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    await pipeline(stream, res);
  }
}
