import {
    Controller,
    Get,
    Post,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { FeedbackLearningService } from '../services/feedback-learning.service';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../auth/decorators/permissions.decorator';

/**
 * 反馈学习控制器（Task 29）
 *
 * 端点：
 * - POST /sprite-assistant/feedback/learn      触发学习（从反馈中提取偏好规则）
 * - GET  /sprite-assistant/feedback/progress   学习进度可视化
 *
 * 注意：POST /sprite-assistant/feedback 的权威定义在
 *       sprite-assistant.controller.ts（P1-02 修复去重）。
 */
@ApiTags('反馈学习')
@ApiBearerAuth()
@RequirePermissions('data:own_accounts')
@Controller('sprite-assistant/feedback')
export class FeedbackLearningController {
    constructor(private readonly feedbackService: FeedbackLearningService) { }

    @Post('learn')
    @ApiOperation({ summary: '触发学习：从反馈中提取偏好规则' })
    async learn(@CurrentUser() user: { id: string }) {
        return this.feedbackService.learnFromFeedback(user.id);
    }

    @Get('progress')
    @ApiOperation({ summary: '获取学习进度可视化数据' })
    async progress(@CurrentUser() user: { id: string }) {
        return this.feedbackService.getLearningProgress(user.id);
    }
}
