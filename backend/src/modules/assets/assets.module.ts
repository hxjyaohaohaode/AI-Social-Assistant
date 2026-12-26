import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AssetsController } from './assets.controller';
import { AssetFilesController } from './asset-files.controller';
import { AssetsService } from './assets.service';
import { MinioClientService } from './minio-client.service';
import { AssetEntity } from '../../database/entities/asset.entity';
import { AssetCombinationEntity } from '../../database/entities/asset-combination.entity';
import { FixedAssetEntity } from '../../database/entities/fixed-asset.entity';
import { FixedAssetsService } from './fixed-assets.service';
import { FixedAssetsController } from './fixed-assets.controller';
import { AssetUploadService } from './services/asset-upload.service';
import { AssetQueryService } from './services/asset-query.service';
import { AssetVersionService } from './services/asset-version.service';
import { AssetCombinationService } from './services/asset-combination.service';
// 漏洞3修复：导入文件校验服务，提供 MIME + 魔术字节双重校验 + 文件名净化
import { FileValidationService } from './services/file-validation.service';
// P1-10.1 + P1-10.2：缩略图生成服务（sharp + ffmpeg），替换"复制原图"占位
import { ThumbnailService } from './services/thumbnail.service';

@Module({
  imports: [TypeOrmModule.forFeature([AssetEntity, AssetCombinationEntity, FixedAssetEntity])],
  controllers: [AssetsController, FixedAssetsController, AssetFilesController],
  providers: [
    AssetsService,
    MinioClientService,
    FixedAssetsService,
    // 拆分后的子 Service：仅在模块内部使用，由 AssetsService 注入并委托调用
    AssetUploadService,
    AssetQueryService,
    AssetVersionService,
    AssetCombinationService,
    // 漏洞3修复：文件校验服务，供 AssetUploadService 与 AssetVersionService 共用
    FileValidationService,
    // P1-10：缩略图生成服务，供 AssetUploadService 与 AssetVersionService 共用
    ThumbnailService,
  ],
  exports: [
    AssetsService,
    MinioClientService,
    FixedAssetsService,
    ThumbnailService,
    // P1（2026-08）：导出 FileValidationService，供 SmartAssetLibraryModule 的
    // 上传链路复用魔术字节校验能力（跨模块最小改动方式）
    FileValidationService,
  ],
})
export class AssetsModule { }
