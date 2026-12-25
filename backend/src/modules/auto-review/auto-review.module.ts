import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AutoReviewController } from './auto-review.controller';
import { AutoReviewService } from './auto-review.service';
import { ReviewReportEntity } from './entities/review-report.entity';

/**
 * 自动审片模块（Task 26）
 *
 * 设计意图：
 * - 独立模块，避免与 sprite-assistant 的轻量 video-review 服务混淆
 * - 提供五维度审片能力（屏幕合规 / 音频 / 字幕 / 平台规范 / 时长）
 * - 对外暴露 AutoReviewService 供其他模块（如发布前审查）按需调用
 */
@Module({
    imports: [TypeOrmModule.forFeature([ReviewReportEntity])],
    controllers: [AutoReviewController],
    providers: [AutoReviewService],
    exports: [AutoReviewService],
})
export class AutoReviewModule { }
