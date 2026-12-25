/**
 * 对象存储模块（P1-10.3 实化）
 *
 * 设计意图：
 *   - 提供统一的对外对象存储接口，封装阿里云 OSS 客户端
 *   - 启动时 fail-closed：缺失 OSS_* 配置时启动即失败，不返回 null
 *   - 通过 @Global() 注册，供 AssetsModule / SmartAssetLibraryModule 等共享使用
 *
 * 信息时效：截至 2026-07-30
 */
import { Global, Module } from '@nestjs/common';
import { OssService } from './oss.service';

@Global()
@Module({
    providers: [OssService],
    exports: [OssService],
})
export class StorageModule {}
