import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { ApiKeysController } from './api-keys.controller';
import { ApiKeysService } from './api-keys.service';
import { ApiKeyEntity } from './entities/api-key.entity';
import { MatrixModule } from '../matrix/matrix.module';
import { AiProviderFallbackService } from './fallback/ai-provider-fallback.service';
import { AiProviderKeyStateStore } from './fallback/ai-provider-key-state.store';

/**
 * ApiKeysModule — API 密钥管理模块。
 *
 * 循环依赖说明（截至 2026-07-18）：
 * - MatrixModule → AiModule → ApiKeysModule → MatrixModule（三角循环）
 * - 根因：ApiKeysService 依赖 MatrixModule 的 SecurityService 做密钥加解密
 * - 修复：使用 forwardRef() 延迟解析 MatrixModule，打破编译期循环
 * - 后续优化方向：将 SecurityService 抽离到独立 SecurityModule
 *
 * Task 3.3（2026-08-14）：注册并导出 AI 供应商兜底链
 * - AiProviderKeyStateStore：Key 冷却/幂等 Redis 标记存取
 * - AiProviderFallbackService：AI_PROVIDER 层策略（primary_key→backup_key→
 *   cross_provider→explicit_failure），供 chat-proxy / ai-studio 等调用方注入；
 *   依赖 FallbackMatrixService（@Global FallbackModule，app.module 已注册）
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([ApiKeyEntity]),
    HttpModule,
    forwardRef(() => MatrixModule),
  ],
  controllers: [ApiKeysController],
  providers: [ApiKeysService, AiProviderKeyStateStore, AiProviderFallbackService],
  exports: [ApiKeysService, AiProviderFallbackService],
})
export class ApiKeysModule {}
