/**
 * 通用回收站模块 — 全局可注入
 *
 * 设计意图：
 *   1. @Global() 模块：所有业务模块均可直接注入 RecycleBinService，无需重复 import
 *   2. 注册 RecycleBinEntity 实体（TypeORM 自动 synchronize 建表/加字段）
 *   3. 注册 RecycleBinCronTask 定时任务（每天凌晨 3 点清理过期项）
 *   4. 导出 RecycleBinService 供业务层调用 softDelete/restore/permanentDelete
 *
 * 与现有 AssetRecycleService 的关系：
 *   - AssetRecycleService 专注素材场景（含文件清理），使用 RecycleBinEntity
 *   - 本模块的 RecycleBinService 提供通用能力（不涉及业务文件）
 *   - 两者共享 recycle_bin 表，互不冲突（通过 entityType 区分）
 *
 * 信息时效：截至 2026-07-19
 */
import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RecycleBinEntity } from '../entities/recycle-bin.entity';
import { RecycleBinService } from '../services/recycle-bin.service';
import { RecycleBinController } from '../controllers/recycle-bin.controller';
import { RecycleBinCronTask } from '../tasks/recycle-bin-cron.task';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([RecycleBinEntity])],
  controllers: [RecycleBinController],
  providers: [RecycleBinService, RecycleBinCronTask],
  exports: [RecycleBinService],
})
export class RecycleBinModule {}
