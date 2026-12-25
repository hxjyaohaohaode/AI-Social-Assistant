/**
 * UnifiedPublishService 发布错误分类单测（2026-08-23 P2）。
 *
 * 修复背景：此前所有发布失败一律盲目重试 3 次；现按错误性质分类，
 * 永久性失败（内容违规/凭据无效/账号封禁/4xx 业务码）立即终止重试，
 * 仅瞬时错误（网络/超时/5xx）参与指数退避重试。
 */
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Repository } from 'typeorm';
import { LLMRouterService } from '../../ai/services/llm-router.service';
import { ContentService } from '../../content/content.service';
import { PublishRecordEntity } from '../../publish/entities/publish-record.entity';
import { AuditLogEntity } from '../../../common/entities/audit-log.entity';
import { SecurityService } from '../../matrix/services/security.service';
import { PlatformAdapterFactory } from './platform-adapter.factory';
import { PlatformAccountService } from './platform-account.service';
import { UnifiedPublishService } from './unified-publish.service';

function buildService(): UnifiedPublishService {
  const recordRepo = {} as unknown as Repository<PublishRecordEntity>;
  const auditRepo = {} as unknown as Repository<AuditLogEntity>;
  return new UnifiedPublishService(
    recordRepo,
    auditRepo,
    {} as PlatformAdapterFactory,
    {} as PlatformAccountService,
    { encrypt: jest.fn(), decrypt: jest.fn() } as unknown as SecurityService,
    {} as ContentService,
    {} as LLMRouterService,
  );
}

describe('classifyPublishError（P2 重试分类）', () => {
  let classify: (err: unknown) => 'permanent' | 'transient';

  beforeEach(() => {
    const service = buildService();
    classify = (err: unknown): 'permanent' | 'transient' =>
      // 私有方法白盒断言：仅验证分类逻辑本身
      (service as unknown as { classifyPublishError(e: unknown): 'permanent' | 'transient' })
        .classifyPublishError(err);
  });

  it.each([
    ['NestJS BadRequest（业务校验）', new BadRequestException('标题超出平台限制')],
    ['NestJS Unauthorized（凭据无效）', new UnauthorizedException('access_token 已失效')],
    ['NestJS Forbidden（无权限）', new ForbiddenException('账号被禁止发布')],
    ['NestJS NotFound', new NotFoundException('目标不存在')],
  ])('%s → permanent', (_label, err) => {
    expect(classify(err)).toBe('permanent');
  });

  it.each([
    ['4xx 业务码', { response: { status: 403 } }],
    ['401 业务码', { response: { status: 401 } }],
  ])('%s → permanent', (_label, err) => {
    expect(classify(err)).toBe('permanent');
  });

  it.each([
    ['5xx 服务端错误', { response: { status: 502 } }],
    ['网络抖动', Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })],
    ['请求超时', new Error('timeout of 10000ms exceeded')],
    ['连接拒绝', Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })],
  ])('%s → transient', (_label, err) => {
    expect(classify(err)).toBe('transient');
  });

  it.each([
    ['内容违规关键词', new Error('publish rejected: content violation detected')],
    ['账号封禁关键词', new Error('account banned by platform')],
    ['凭据无效关键词', new Error('invalid credential for douyin')],
  ])('%s → permanent', (_label, err) => {
    expect(classify(err)).toBe('permanent');
  });

  it('普通未知错误默认视为瞬时（保守可重试）', () => {
    expect(classify(new Error('something went wrong'))).toBe('transient');
  });
});
