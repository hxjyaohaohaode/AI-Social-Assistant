/**
 * 智能素材库模块
 *
 * 设计意图：
 *   1. 统一注册 5 个 Entity + 7 个 Service + 1 个 Controller
 *   2. 导入 AiModule（提供 LLMRouterService，用于视觉识别与语义搜索）
 *   3. 导入 SettingsModule（提供 SettingsService，用于读取识别模式配置）
 *   4. 导出 SmartAssetService，供其他模块调用
 *
 * 依赖关系：
 *   SmartAssetModule → AiModule → ApiKeysModule + ModelConfigModule
 *   SmartAssetModule → SettingsModule
 *   无循环依赖
 *
 * 信息时效：截至 2026-07-18
 */
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SmartAssetEntity } from './entities/smart-asset.entity';
import { SmartAssetTagEntity } from './entities/smart-asset-tag.entity';
import { SmartAssetClusterEntity } from './entities/smart-asset-cluster.entity';
import { SmartAssetClusterItemEntity } from './entities/smart-asset-cluster-item.entity';
import { SmartAssetRelationEntity } from './entities/smart-asset-relation.entity';
import { RecycleBinEntity } from '../../common/entities/recycle-bin.entity';
import { AuditLogEntity } from '../../common/entities/audit-log.entity';
import { SmartAssetController } from './smart-asset.controller';
import { AssetUploadService } from './services/asset-upload.service';
import { AssetRecognitionService } from './services/asset-recognition.service';
import { AssetClusterService } from './services/asset-cluster.service';
import { AssetRelationService } from './services/asset-relation.service';
import { AssetSearchService } from './services/asset-search.service';
import { AssetRecycleService } from './services/asset-recycle.service';
import { SmartAssetService } from './services/smart-asset.service';
import { AssetBatchService } from './services/asset-batch.service';
import { AiModule } from '../ai/ai.module';
import { SettingsModule } from '../settings/settings.module';
// P1-10.1 + P1-10.2：从 AssetsModule 导入 ThumbnailService（sharp + ffmpeg 缩略图生成）
import { AssetsModule } from '../assets/assets.module';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            SmartAssetEntity,
            SmartAssetTagEntity,
            SmartAssetClusterEntity,
            SmartAssetClusterItemEntity,
            SmartAssetRelationEntity,
            RecycleBinEntity,
            AuditLogEntity,
        ]),
        // AiModule 提供 LLMRouterService（视觉识别 + 语义搜索）
        AiModule,
        // SettingsModule 提供 SettingsService（读取识别模式配置）
        SettingsModule,
        // P1-10：导入 AssetsModule 以获取 ThumbnailService（缩略图生成）
        AssetsModule,
    ],
    controllers: [SmartAssetController],
    providers: [
        AssetUploadService,
        AssetRecognitionService,
        AssetClusterService,
        AssetRelationService,
        AssetSearchService,
        AssetRecycleService,
        SmartAssetService,
        AssetBatchService,
    ],
    exports: [SmartAssetService],
})
export class SmartAssetLibraryModule { }
