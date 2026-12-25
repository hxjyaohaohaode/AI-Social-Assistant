import { Module } from '@nestjs/common';
import { CapabilitiesController } from './capabilities.controller';
import { CapabilitiesService } from './capabilities.service';

/**
 * CapabilitiesModule — 平台能力注册表模块。
 *
 * 纯静态数据模块：无数据库/外部依赖，仅暴露 GET /api/capabilities
 * （全局前缀 api 见 main.ts:167）。
 */
@Module({
  controllers: [CapabilitiesController],
  providers: [CapabilitiesService],
})
export class CapabilitiesModule {}
