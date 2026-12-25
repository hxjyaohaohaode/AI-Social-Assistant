import {
    Controller,
    Get,
    Post,
    Put,
    Delete,
    Param,
    Body,
    Query,
    UseGuards,
    HttpCode,
    HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { ScrmService } from './scrm.service';
import { TagService } from './tag.service';
import {
    CreateExternalContactDto,
    UpdateExternalContactDto,
    CreateStaffDto,
    UpdateStaffDto,
    TransferContactsDto,
    QueryChatRecordsDto,
} from './dto/scrm.dto';
import {
    CreateTagDto,
    UpdateTagDto,
    CreateTagGroupDto,
    UpdateTagGroupDto,
    CreateTagRuleDto,
    UpdateTagRuleDto,
    BatchTagContactsDto,
    UpdateCustomerProfileDto,
} from './dto/tag.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';

/**
 * SCRM Controller — 企微客户管理 + 沟通记录 + 客户继承。
 *
 * 路径前缀：/api/scrm
 */
@ApiTags('企微 SCRM')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('super_admin', 'admin')
@Controller('scrm')
export class ScrmController {
    constructor(
        private readonly scrmService: ScrmService,
        private readonly tagService: TagService,
    ) {}

    // ── 员工管理 ──

    @Get('staffs')
    @ApiOperation({ summary: '查询员工列表' })
    async findAllStaff() {
        return this.scrmService.findAllStaff();
    }

    @Get('staffs/:id')
    @ApiOperation({ summary: '查询员工详情' })
    async findStaffById(@Param('id') id: string) {
        return this.scrmService.findStaffById(id);
    }

    @Post('staffs')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '创建员工' })
    async createStaff(@Body() dto: CreateStaffDto) {
        return this.scrmService.createStaff(dto);
    }

    @Put('staffs/:id')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '更新员工' })
    async updateStaff(@Param('id') id: string, @Body() dto: UpdateStaffDto) {
        return this.scrmService.updateStaff(id, dto);
    }

    @Delete('staffs/:id')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '删除员工' })
    async removeStaff(@Param('id') id: string) {
        await this.scrmService.removeStaff(id);
        return { success: true };
    }

    // ── 客户继承 ──

    @Post('staffs/transfer')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '客户继承：员工离职 → 客户转交' })
    async transferContacts(@Body() dto: TransferContactsDto) {
        return this.scrmService.transferContacts(dto);
    }

    // ── 客户管理 ──

    @Get('contacts')
    @ApiOperation({ summary: '查询客户列表' })
    async findAllContacts(
        @Query('staffId') staffId?: string,
        @Query('status') status?: string,
        @Query('keyword') keyword?: string,
        @Query('page') page = 1,
        @Query('limit') limit = 20,
    ) {
        return this.scrmService.findAllContacts({
            staffId,
            status,
            keyword,
            page: Number(page),
            limit: Number(limit),
        });
    }

    @Get('contacts/:id')
    @ApiOperation({ summary: '查询客户详情' })
    async findContactById(@Param('id') id: string) {
        return this.scrmService.findContactById(id);
    }

    @Post('contacts')
    @ApiOperation({ summary: '创建客户（手动添加）' })
    async createContact(@Body() dto: CreateExternalContactDto) {
        return this.scrmService.createContact(dto);
    }

    @Put('contacts/:id')
    @ApiOperation({ summary: '更新客户' })
    async updateContact(@Param('id') id: string, @Body() dto: UpdateExternalContactDto) {
        return this.scrmService.updateContact(id, dto);
    }

    @Delete('contacts/:id')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '删除客户' })
    async removeContact(@Param('id') id: string) {
        await this.scrmService.removeContact(id);
        return { success: true };
    }

    @Post('contacts/sync')
    @Roles('super_admin', 'admin')
    @HttpCode(HttpStatus.NOT_IMPLEMENTED)
    @ApiOperation({
        summary: '同步企微外部联系人（增量）— P1-10.5 显式禁用',
        description: '功能未实现，预留接口。请求将返回 501 Not Implemented。',
    })
    async syncContacts() {
        // P1-10.5：企微同步功能未实现，显式禁用并抛 NotImplementedException
        // 设计意图：spec 允许"实化或显式禁用"二选一，本任务选择显式禁用路径
        return this.scrmService.syncContactsFromWeWork();
    }

    // ── 沟通记录 ──

    @Get('chat-records')
    @ApiOperation({ summary: '查询聊天记录' })
    async findChatRecords(@Query() dto: QueryChatRecordsDto) {
        return this.scrmService.findChatRecords(dto);
    }

    @Post('chat-records/:id/review')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '审核聊天记录' })
    async reviewChatRecord(@Param('id') id: string, @Body('remark') remark: string) {
        return this.scrmService.reviewChatRecord(id, remark);
    }

    // ── 标签管理 ──

    @Get('tags')
    @ApiOperation({ summary: '查询标签列表' })
    async findAllTags(@Query('dimension') dimension?: string) {
        return this.tagService.findAllTags(dimension);
    }

    // 静态路由 /tags/distribution 必须声明在参数路由 /tags/:id 之前，
    // 否则 :id 会捕获 "distribution" 导致遮蔽（P1-01 修复）。
    @Get('tags/distribution')
    @ApiOperation({ summary: '查询标签分布' })
    async getTagDistribution() {
        return this.tagService.getTagDistribution();
    }

    @Get('tags/:id')
    @ApiOperation({ summary: '查询标签详情' })
    async findTagById(@Param('id') id: string) {
        return this.tagService.findTagById(id);
    }

    @Post('tags')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '创建标签' })
    async createTag(@Body() dto: CreateTagDto) {
        return this.tagService.createTag(dto);
    }

    @Put('tags/:id')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '更新标签' })
    async updateTag(@Param('id') id: string, @Body() dto: UpdateTagDto) {
        return this.tagService.updateTag(id, dto);
    }

    @Delete('tags/:id')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '删除标签' })
    async removeTag(@Param('id') id: string) {
        await this.tagService.removeTag(id);
        return { success: true };
    }

    @Post('tags/batch-apply')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '批量给客户打标签' })
    async batchTagContacts(@Body() dto: BatchTagContactsDto) {
        return this.tagService.batchTagContacts(dto);
    }

    // ── 标签分组 ──

    @Get('tag-groups')
    @ApiOperation({ summary: '查询标签分组列表' })
    async findAllGroups() {
        return this.tagService.findAllGroups();
    }

    @Post('tag-groups')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '创建标签分组' })
    async createGroup(@Body() dto: CreateTagGroupDto) {
        return this.tagService.createGroup(dto);
    }

    @Put('tag-groups/:id')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '更新标签分组' })
    async updateGroup(@Param('id') id: string, @Body() dto: UpdateTagGroupDto) {
        return this.tagService.updateGroup(id, dto);
    }

    @Delete('tag-groups/:id')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '删除标签分组' })
    async removeGroup(@Param('id') id: string) {
        await this.tagService.removeGroup(id);
        return { success: true };
    }

    // ── 标签规则 ──

    @Get('tag-rules')
    @ApiOperation({ summary: '查询标签规则列表' })
    async findAllRules() {
        return this.tagService.findAllRules();
    }

    @Post('tag-rules')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '创建标签规则' })
    async createRule(@Body() dto: CreateTagRuleDto) {
        return this.tagService.createRule(dto);
    }

    @Put('tag-rules/:id')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '更新标签规则' })
    async updateRule(@Param('id') id: string, @Body() dto: UpdateTagRuleDto) {
        return this.tagService.updateRule(id, dto);
    }

    @Delete('tag-rules/:id')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '删除标签规则' })
    async removeRule(@Param('id') id: string) {
        await this.tagService.removeRule(id);
        return { success: true };
    }

    @Post('tag-rules/execute')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '执行规则引擎（手动触发）' })
    async executeRules() {
        return this.tagService.executeRules();
    }

    // ── 客户画像 ──

    @Get('profiles/:contactId')
    @ApiOperation({ summary: '查询客户画像' })
    async getProfile(@Param('contactId') contactId: string) {
        return this.tagService.getProfile(contactId);
    }

    @Put('profiles/:contactId')
    @Roles('super_admin', 'admin')
    @ApiOperation({ summary: '更新客户画像' })
    async updateProfile(
        @Param('contactId') contactId: string,
        @Body() dto: UpdateCustomerProfileDto,
    ) {
        return this.tagService.updateProfile(contactId, dto);
    }
}
