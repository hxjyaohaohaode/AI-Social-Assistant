import {
    Controller,
    Get,
    Post,
    Param,
    Body,
    Logger,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import {
    PersonalityLearningService,
    PersonalityFeedbackInput,
    PersonalityStats,
} from './services/personality-learning.service';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';

/**
 * 人格管理控制器（Task 23.3）
 *
 * 端点设计：
 * - POST /sprite-assistant/personality/feedback  记录人格反馈
 * - GET  /sprite-assistant/personality/:id/stats 获取人格反馈统计
 *
 * 设计意图：
 * - 与主控制器分离，保持单一职责（规范 4.2 架构质量底线）
 * - 人格反馈用于学习，统计用于展示各人格表现
 */
@ApiTags('智能助手-人格')
@ApiBearerAuth()
@RequirePermissions('data:own_accounts')
@Controller('sprite-assistant/personality')
export class PersonalityController {
    private readonly logger = new Logger(PersonalityController.name);

    constructor(
        private readonly personalityLearningService: PersonalityLearningService,
    ) { }

    @Post('feedback')
    @ApiOperation({ summary: '记录人格反馈（点赞 / 点踩）' })
    async recordFeedback(
        @Body() body: {
            personalityId: string;
            feedbackType: 'like' | 'dislike';
            messageContent: string;
            responseContent: string;
            comment?: string;
        },
        @CurrentUser() user: { id: string },
    ) {
        const input: PersonalityFeedbackInput = {
            personalityId: body.personalityId,
            userId: user.id,
            feedbackType: body.feedbackType,
            messageContent: body.messageContent,
            responseContent: body.responseContent,
            comment: body.comment,
        };
        this.logger.log(
            `人格反馈: personality=${body.personalityId} type=${body.feedbackType}`,
        );
        return this.personalityLearningService.recordFeedback(input);
    }

    @Get(':id/stats')
    @ApiOperation({ summary: '获取人格反馈统计' })
    async getStats(@Param('id') id: string): Promise<PersonalityStats> {
        return this.personalityLearningService.getPersonalityStats(id);
    }
}
