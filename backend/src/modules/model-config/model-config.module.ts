/**
 * 模型配置中心模块
 *
 * 设计意图：
 *   独立的模型配置管理模块，提供提供商配置、路由策略、故障切换、
 *   成本看板、配额管理、调用日志、模型测试场等完整能力。
 *
 *   模块依赖：
 *   - TypeOrmModule: 注册 3 个实体
 *   - HttpModule: ModelTestService 的 HTTP 调用
 *   - MatrixModule: 提供 SecurityService（加密 API Key）
 *   - ApiKeysModule: 提供 ApiKeysService（解析系统统一密钥）
 *
 *   注意：本模块不导入 AiModule，避免循环依赖。
 *   AiModule 单向导入本模块。
 *
 * 信息时效：截至 2026-07-15
 */
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HttpModule } from '@nestjs/axios';
import { MatrixModule } from '../matrix/matrix.module';
import { ApiKeysModule } from '../api-keys/api-keys.module';
import { ModelConfigController } from './model-config.controller';
import { ApiKeyCryptoService } from './services/api-key-crypto.service';
import { ModelRouteService } from './services/model-route.service';
import { ModelFailoverService } from './services/model-failover.service';
import { CostDashboardService } from './services/cost-dashboard.service';
import { QuotaService } from './services/quota.service';
import { CallLogService } from './services/call-log.service';
import { ModelTestService } from './services/model-test.service';
import { ModelProviderEntity } from './entities/model-provider.entity';
import { ModelCallLogEntity } from './entities/model-call-log.entity';
import { ModelQuotaEntity } from './entities/model-quota.entity';

@Module({
    imports: [
        TypeOrmModule.forFeature([
            ModelProviderEntity,
            ModelCallLogEntity,
            ModelQuotaEntity,
        ]),
        HttpModule,
        MatrixModule,
        ApiKeysModule,
    ],
    controllers: [ModelConfigController],
    providers: [
        ApiKeyCryptoService,
        ModelRouteService,
        ModelFailoverService,
        CostDashboardService,
        QuotaService,
        CallLogService,
        ModelTestService,
    ],
    exports: [
        ApiKeyCryptoService,
        ModelRouteService,
        ModelFailoverService,
        CostDashboardService,
        QuotaService,
        CallLogService,
        ModelTestService,
    ],
})
export class ModelConfigModule { }
