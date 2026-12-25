/**
 * 场景矩阵构建与空格清剿（deep-harden-fallback-matrix Task 5.1 / Wave 6）
 *
 * 三部分：
 *   5.1.1 场景矩阵文档（本文件常量 SCENARIO_MATRIX，逐格标注系统行为 + 测试引用，
 *        断言无空行为描述；UNCOVERED/partial 格必附原因注释）
 *   5.1.2 边界覆盖清单（fs 防回归索引：断言既有边界测试文件存在且关键 describe/it
 *        命名可发现——并发确认/刷新并发/Key 轮换在途/重复发布去重/队列积压退避/
 *        长任务恢复/乐观锁并发双执行/挂起告警/IDOR 防存在性探测/矩阵骨架熔断）
 *   5.1.3 矩阵空格清剿（高危 UNCOVERED 格补集成风格用例，mock 依赖层，
 *        断言任务挂起 + 告警而非假成功）
 *
 * 维度以实物为准（不虚构）：
 *   角色 5：super_admin/admin/operator/creator/viewer（database/seeds/roles.seed.ts，
 *           任务预期 editor/analyst 实际不存在，以 seed 实物为准——spec 风险声明 5）
 *   平台 3：douyin/xiaohongshu/wechat_channel（platform-account.entity.ts 平台枚举；
 *           任务写 weixin_channels，实体实物为 wechat_channel 即视频号，本矩阵用实物枚举）
 *   账号态 5：healthy/cookie_expired/oauth_expired/rate_limited/banned
 *           （映射实现 AccountFailureCategory：cookie_invalid/token_expired/rate_limited/banned）
 *   依赖态 4：normal/degraded/circuit_open/offline
 *
 * 行为依据（已实现兜底矩阵，非虚构）：
 *   - common/fallback/fallback-matrix.service.ts（层状态机 CLOSED/OPEN/HALF_OPEN + 事件语义）
 *   - modules/matrix/services/account-matrix-fallback.service.ts（ACCOUNT_MATRIX 四通道链）
 *   - queue/publish-fallback.service.ts（PUBLISH_CHANNEL oauth→cookie→spawn→queue 四通道链）
 *   - modules/auth/guards/permission.guard（角色门禁，viewer/creator 无 operation:publish_content）
 *
 * 信息时效：截至 2026-08-15；外部 OAuth/真实发布本机不可真实执行（spec 风险声明 1），
 * 故障行为以 mock 故障注入逼近，标注"待生产实测"。
 */
import * as fs from 'fs';
import * as path from 'path';
import { Repository } from 'typeorm';
import {
  FallbackMatrixService,
  FallbackChainError,
  FallbackOutcome,
} from './common/fallback/fallback-matrix.service';
import { FallbackEventEntity } from './common/fallback/fallback-event.entity';
import { PlatformAccountEntity } from './modules/matrix/entities/platform-account.entity';
import { AccountMatrixFallbackService } from './modules/matrix/services/account-matrix-fallback.service';
import type { ProxyManagerService } from './modules/matrix/services/proxy-manager.service';
import type { NotificationService } from './modules/notification/notification.service';
import type Redis from 'ioredis';

// ============================== 5.1.1 场景矩阵常量 ==============================

/** 覆盖状态：covered=有直接测试引用；partial=关键分支有覆盖但有子分支无专门用例；UNCOVERED=无覆盖 */
type CoverageStatus = 'covered' | 'partial' | 'UNCOVERED';

/** 单层规则：行为文本 + 测试引用 + 覆盖状态 + 未覆盖原因（covered 时必须为 null） */
interface LayerRule {
  text: string;
  refs: string[];
  status: CoverageStatus;
  reason: string | null;
}

const ROLES = ['super_admin', 'admin', 'operator', 'creator', 'viewer'] as const;
const PLATFORMS = ['douyin', 'xiaohongshu', 'wechat_channel'] as const;
const ACCOUNT_STATES = ['healthy', 'cookie_expired', 'oauth_expired', 'rate_limited', 'banned'] as const;
const DEPENDENCY_STATES = ['normal', 'degraded', 'circuit_open', 'offline'] as const;

type RoleCode = (typeof ROLES)[number];
type PlatformCode = (typeof PLATFORMS)[number];
type AccountState = (typeof ACCOUNT_STATES)[number];
type DependencyState = (typeof DEPENDENCY_STATES)[number];

/** 矩阵单元格：角色 × 平台 × 账号态 × 依赖态 → 系统行为 + 测试引用 */
interface ScenarioCell {
  key: string;
  role: RoleCode;
  platform: PlatformCode;
  accountState: AccountState;
  dependencyState: DependencyState;
  behavior: string;
  testRefs: string[];
  status: CoverageStatus;
  uncoveredReason: string | null;
}

/** 权限门禁层（最前置；依据 roles.seed.ts 权限目录 + permission.guard 语义） */
const ROLE_GATE: Record<RoleCode, LayerRule> = {
  super_admin: {
    text: '权限门禁：permissions=["*"] 短路全量放行',
    refs: ['modules/auth/guards/permission.guard.spec.ts（super_admin: permissions 含 "*" → 通过所有权限检查）'],
    status: 'covered',
    reason: null,
  },
  admin: {
    text: '权限门禁：具备 operation:publish_content（roles.seed admin 权限目录）→ 放行',
    refs: ['modules/auth/guards/permission.guard.spec.ts（操作权限 AND 逻辑）'],
    status: 'covered',
    reason: null,
  },
  operator: {
    text: '权限门禁：具备 operation:publish_content（roles.seed operator 权限目录）→ 放行',
    refs: ['modules/auth/guards/permission.guard.spec.ts（操作权限 AND 逻辑）'],
    status: 'covered',
    reason: null,
  },
  creator: {
    text: '权限门禁：缺失 operation:publish_content（roles.seed creator 仅内容创建/编辑权限）→ PermissionGuard 抛 ForbiddenException(403)',
    refs: ['modules/auth/guards/permission.guard.spec.ts（操作权限缺失任一 → 抛 ForbiddenException）'],
    status: 'covered',
    reason: null,
  },
  viewer: {
    text: '权限门禁：缺失 operation:publish_content（roles.seed viewer 仅只读权限）→ PermissionGuard 抛 ForbiddenException(403)',
    refs: ['modules/auth/guards/permission.guard.spec.ts（操作权限缺失任一 → 抛 ForbiddenException）'],
    status: 'covered',
    reason: null,
  },
};

/** 账号矩阵层（ACCOUNT_MATRIX：account_primary → group_healthy_substitute → proxy_pool → cooldown_reassign） */
const ACCOUNT_RULES: Record<AccountState, LayerRule> = {
  healthy: {
    text: '账号矩阵：account_primary 本地健康检查通过（不调平台 API 防风控）→ 以原账号进入内层发布通道链',
    refs: ['modules/matrix/services/account-matrix-fallback.service.spec.ts（策略注册 + 场景 e 内层结果透传）'],
    status: 'covered',
    reason: null,
  },
  cookie_expired: {
    text: '账号矩阵：accountStatus=expired + bindingType=cookie → 类别 cookie_invalid，原账号打 900s Redis 冷却（fail-open）→ group_healthy_substitute 组内健康账号顶替（healthScore DESC → lastSyncAt DESC）',
    refs: ['modules/matrix/services/account-matrix-fallback.service.spec.ts（场景 a：expired 账号被跳过，组内健康分最高账号顶替并成功，事件与冷却完整——bindingType=cookie 用例）'],
    status: 'covered',
    reason: null,
  },
  oauth_expired: {
    text: '账号矩阵：bindingType=oauth 且 tokenExpiresAt 已过 → 类别 token_expired，原账号打 900s 冷却 → 组内健康账号顶替',
    refs: ['src/scenario-matrix.spec.ts（5.1.3 清剿用例：oauth_expired 原账号 tokenExpiresAt 过期判定 → token_expired 冷却 900s + 改派成功）'],
    status: 'covered',
    reason: null,
  },
  rate_limited: {
    text: '账号矩阵：healthScore < ACCOUNT_MATRIX_MIN_HEALTH_SCORE(60) → 疑似限流 rate_limited，原账号打 600s 短冷却 → 组内健康账号顶替',
    refs: [
      'modules/matrix/services/account-matrix-fallback.service.spec.ts（场景 a：健康分低于阈值（60）的候选不参与改派——候选侧同阈值筛选）',
    ],
    status: 'partial',
    reason:
      '原账号侧 healthScore<阈值 → rate_limited 判定分支无专门用例（既有覆盖在候选筛选侧）；' +
      '判定函数 assessAccountHealth 与凭证失效共用同一改派链路，行为一致性风险低，留待后续补专门用例',
  },
  banned: {
    text: '账号矩阵：accountStatus=banned → 原账号打 1800s 长冷却 → 组内顶替；全组不健康 → cooldown_reassign 末态 suspended 挂起 + AccountSuspendedError + 双路告警（sendSystemAlert + create account_matrix_suspended），调用方置 pending，禁止假成功',
    refs: [
      'modules/matrix/services/account-matrix-fallback.service.spec.ts（场景 b：唯一健康账号也被封 → suspended + 双路告警 + failed 事件）',
      'src/queue/processors/publish-retry.processor.spec.ts（Task 3.4 全组不健康：suspended → 记录 pending 挂起，不 throw 不再退避）',
    ],
    status: 'covered',
    reason: null,
  },
};

/** 依赖态层（内层 PUBLISH_CHANNEL：oauth_api → cookie_bridge → python_spawn → republish_queue） */
const DEPENDENCY_RULES: Record<DependencyState, LayerRule> = {
  normal: {
    text: '发布通道：oauth_api 主链路直接成功（degraded=false 零兜底调用）；平台返回无 postId 视为失败防假成功',
    refs: ['src/queue/publish-fallback.service.spec.ts（OAuth 成功：channel=oauth_api / OAuth 返回无 postId 视为失败并降级）'],
    status: 'covered',
    reason: null,
  },
  degraded: {
    text: '发布通道：oauth_api 失败 → cookie_bridge 承接（forceSource=cookie，HTTP→spawn 判定）→ 再失败 python_spawn 直发；两通道均要求返回 platform_content_id，缺失按失败处理防假成功',
    refs: [
      'src/queue/publish-fallback.service.spec.ts（故障注入 b：channel=cookie_bridge / spawn 承接 / 无 platform_content_id 按失败处理）',
    ],
    status: 'covered',
    reason: null,
  },
  circuit_open: {
    text: '发布通道层连续 3 次失败进 OPEN：冷却期(300s)内 oauth_api 0 调用直走 cookie_bridge；半开探测(60s 限频)成功 → recovered 事件回 CLOSED',
    refs: ['src/queue/publish-fallback.service.spec.ts（故障注入 d：达阈值进 OPEN 冷却期 0 调用 / 半开探测成功 recovered）'],
    status: 'covered',
    reason: null,
  },
  offline: {
    text: '发布通道：全同步通道失败 → republish_queue 入队（BullMQ 指数退避 attempts=3，jobId=publish-retry-{recordId} 在途幂等去重防重复发布，status=queued 非最终成功不误标 published）；退避耗尽(3/3) → 记录明确 failed + 各通道明细 + 双路告警；入队亦失败 → failed 事件 + FallbackChainError（禁止假成功）',
    refs: [
      'src/queue/publish-fallback.service.spec.ts（全链失败含入队失败 / 重发队列 jobId 去重的假承接防线两用例）',
      'src/queue/processors/publish-retry.processor.spec.ts（非最终失败态 throw 触发退避 / 最终失败态 failed + 双路告警）',
    ],
    status: 'covered',
    reason: null,
  },
};

/** 组合两层的覆盖状态（取较差者）与原因（合并非空原因） */
function combineStatus(a: CoverageStatus, b: CoverageStatus): CoverageStatus {
  const rank: Record<CoverageStatus, number> = { UNCOVERED: 0, partial: 1, covered: 2 };
  return rank[a] <= rank[b] ? a : b;
}

function combineReason(a: string | null, b: string | null): string | null {
  const parts = [a, b].filter((r): r is string => r !== null);
  return parts.length > 0 ? parts.join('；') : null;
}

/** 构建单个单元格（分层组合：门禁 → 账号矩阵 → 内层发布通道；挂起短路优先） */
function buildCell(
  role: RoleCode,
  platform: PlatformCode,
  accountState: AccountState,
  dependencyState: DependencyState,
): ScenarioCell {
  const gate = ROLE_GATE[role];
  const publishRoles: RoleCode[] = ['super_admin', 'admin', 'operator'];

  // 门禁拒绝（creator/viewer）：发布链路零调用，账号态/依赖态不评估（门禁短路）
  if (!publishRoles.includes(role)) {
    return {
      key: `${role}|${platform}|${accountState}|${dependencyState}`,
      role, platform, accountState, dependencyState,
      behavior:
        `【角色 ${role}｜平台 ${platform}｜账号态 ${accountState}｜依赖态 ${dependencyState}】` +
        `${gate.text}；账号态/依赖态不评估（403 短路，账号矩阵层与发布通道层零调用）`,
      testRefs: [...gate.refs],
      status: gate.status,
      uncoveredReason: gate.reason,
    };
  }

  const account = ACCOUNT_RULES[accountState];
  const dependency = DEPENDENCY_RULES[dependencyState];

  // banned：账号层挂起短路（全组不健康），内层发布链不执行；依赖态仅影响告警可达性
  if (accountState === 'banned') {
    const offlineNote =
      dependencyState === 'offline'
        ? '；依赖态=offline：账号层挂起短路在前，内层发布执行器零调用；告警通道失败（sendSystemAlert reject）仅记日志，不改变挂起语义（仍非假成功）'
        : `；依赖态=${dependencyState}：账号层挂起短路在前，内层发布链不执行，依赖态不改变挂起结果`;
    const refs = [...account.refs];
    if (dependencyState === 'offline') {
      refs.push('src/scenario-matrix.spec.ts（5.1.3 清剿用例：banned×offline 挂起 + 告警可达性降级不转假成功）');
    }
    return {
      key: `${role}|${platform}|${accountState}|${dependencyState}`,
      role, platform, accountState, dependencyState,
      behavior:
        `【角色 ${role}｜平台 ${platform}｜账号态 ${accountState}｜依赖态 ${dependencyState}】` +
        `${gate.text} → ${account.text}${offlineNote}`,
      testRefs: refs,
      status: account.status,
      uncoveredReason: account.reason,
    };
  }

  // 其余账号态：账号层产出可用账号后进入内层发布通道链（依赖态决定通道走向）
  return {
    key: `${role}|${platform}|${accountState}|${dependencyState}`,
    role, platform, accountState, dependencyState,
    behavior:
      `【角色 ${role}｜平台 ${platform}｜账号态 ${accountState}｜依赖态 ${dependencyState}】` +
      `${gate.text} → ${account.text}（改派候选筛选条件 platform=${platform}）` +
      `；可用账号进入内层发布通道：${dependency.text}`,
    testRefs: [...account.refs, ...dependency.refs],
    status: combineStatus(account.status, dependency.status),
    uncoveredReason: combineReason(account.reason, dependency.reason),
  };
}

/** 展开的场景矩阵常量（5 角色 × 3 平台 × 5 账号态 × 4 依赖态 = 300 格） */
const SCENARIO_MATRIX: ScenarioCell[] = [];
for (const role of ROLES) {
  for (const platform of PLATFORMS) {
    for (const accountState of ACCOUNT_STATES) {
      for (const dependencyState of DEPENDENCY_STATES) {
        SCENARIO_MATRIX.push(buildCell(role, platform, accountState, dependencyState));
      }
    }
  }
}

/** 读源码文件文本（相对 backend/src 的路径），供"维度以实物为准"与边界索引断言 */
function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(__dirname, relativePath), 'utf8');
}

// ============================== 5.1.1 矩阵断言 ==============================

describe('5.1.1 场景矩阵文档（Task 5.1 / Wave 6）', () => {
  it('矩阵规模 = 5 角色 × 3 平台 × 5 账号态 × 4 依赖态 = 300 格，key 全局唯一', () => {
    expect(SCENARIO_MATRIX).toHaveLength(ROLES.length * PLATFORMS.length * ACCOUNT_STATES.length * DEPENDENCY_STATES.length);
    expect(SCENARIO_MATRIX).toHaveLength(300);
    expect(new Set(SCENARIO_MATRIX.map((c) => c.key)).size).toBe(SCENARIO_MATRIX.length);
  });

  it('逐格断言：行为描述非空且含平台/账号态/依赖态语境；covered 格必有测试引用且无原因注释；非 covered 格必附原因', () => {
    for (const cell of SCENARIO_MATRIX) {
      // 行为描述非空（含足够信息量），且三个维度均可在行为文本中追溯
      expect(cell.behavior.length).toBeGreaterThanOrEqual(30);
      expect(cell.behavior).toContain(cell.platform);
      expect(cell.behavior).toContain(cell.accountState);
      expect(cell.behavior).toContain(cell.dependencyState);

      if (cell.status === 'covered') {
        // 已覆盖格：必须引用真实测试文件；不允许残留未覆盖原因
        expect(cell.testRefs.length).toBeGreaterThanOrEqual(1);
        expect(cell.uncoveredReason).toBeNull();
      } else {
        // partial / UNCOVERED 格：必须附非空原因注释（任务硬性要求）
        expect(cell.uncoveredReason).not.toBeNull();
        expect((cell.uncoveredReason ?? '').length).toBeGreaterThanOrEqual(10);
      }
    }
  });

  it('维度以实物为准（不虚构）：roles.seed.ts 实际角色=矩阵角色（无 editor/analyst）；平台枚举=矩阵平台（视频号实物 wechat_channel）；账号态类别与冷却表存在于实现', () => {
    const seed = readSource('database/seeds/roles.seed.ts');
    for (const role of ROLES) {
      expect(seed).toContain(`code: '${role}'`);
    }
    // 任务预期 editor/analyst 实际不存在于种子——以实物为准的显式防回归
    expect(seed).not.toContain("code: 'editor'");
    expect(seed).not.toContain("code: 'analyst'");
    // 门禁依据：publish 权限码归属（admin/operator 有，creator/viewer 无）
    expect(seed).toContain("'operation:publish_content'");

    const entity = readSource('modules/matrix/entities/platform-account.entity.ts');
    expect(entity).toContain("'douyin' | 'xiaohongshu' | 'wechat_channel'");
    expect(entity).not.toContain("'weixin_channels'");

    const types = readSource('modules/matrix/services/account-matrix-fallback.types.ts');
    for (const category of ['cookie_invalid', 'token_expired', 'rate_limited', 'banned']) {
      expect(types).toContain(`'${category}'`);
    }
    // 冷却时长表（行为文本中 900/600/1800 秒的实物依据）
    expect(types).toContain('banned: 1800');
    expect(types).toContain('cookie_invalid: 900');
    expect(types).toContain('token_expired: 900');
    expect(types).toContain('rate_limited: 600');

    // 门禁层 testRefs 可发现性：creator/viewer 格引用的守卫拒绝用例真实存在
    const guard = readSource('modules/auth/guards/permission.guard.spec.ts');
    expect(guard).toContain('操作权限缺失任一 → 抛 ForbiddenException，错误含缺失权限');
    expect(guard).toContain('super_admin: permissions 含 "*" → 通过所有权限检查');
  });

  it('覆盖统计基线：全矩阵无 UNCOVERED 空格；partial 格集中在 rate_limited 原账号判定分支（已知原因可追溯）', () => {
    const uncovered = SCENARIO_MATRIX.filter((c) => c.status === 'UNCOVERED');
    const partial = SCENARIO_MATRIX.filter((c) => c.status === 'partial');
    const covered = SCENARIO_MATRIX.filter((c) => c.status === 'covered');
    // 5.1.3 清剿后不允许存在无覆盖空格；partial 必须全部有原因
    expect(uncovered).toHaveLength(0);
    expect(partial.length).toBeGreaterThan(0);
    expect(covered.length + partial.length).toBe(SCENARIO_MATRIX.length);
    for (const cell of partial) {
      expect(cell.accountState).toBe('rate_limited');
      expect(cell.uncoveredReason).toContain('rate_limited');
    }
  });
});

// ============================== 5.1.2 边界覆盖清单（fs 防回归索引） ==============================

/** 边界索引条目：边界名 → 文件（相对 src）+ 必须可发现的关键命名 */
const BOUNDARY_INDEX: ReadonlyArray<{
  boundary: string;
  file: string;
  mustContain: string[];
}> = [
  {
    boundary: '并发确认（同一 executionId 并发 confirm / confirm×reject 竞争）',
    file: 'modules/sprite-assistant/services/pending-execution-persistence.spec.ts',
    mustContain: [
      '同一 executionId 并发 confirm 仅一次生效，第二个 404',
      '并发 confirm 与 reject 竞争：仅先到者生效，后到者 404',
    ],
  },
  {
    boundary: '长任务恢复（pending 执行重启后 owner 可继续确认）',
    file: 'modules/sprite-assistant/services/pending-execution-persistence.spec.ts',
    mustContain: ['重启后 owner 可继续确认（新服务实例读同一持久化数据）'],
  },
  {
    boundary: '长任务恢复（workflow 重启恢复扫描 + owner 续作）',
    file: 'modules/sprite-assistant/services/workflow-orchestrator-persistence.spec.ts',
    mustContain: ['重启后 owner 可继续操作', '重启恢复扫描', '新实例 fallbackNode 续作并持久化（第三次重启仍可读）'],
  },
  {
    boundary: '工作流并发双执行（乐观锁冲突仅一次生效）',
    file: 'modules/sprite-assistant/services/workflow-orchestrator-persistence.spec.ts',
    mustContain: ['乐观锁冲突（并发双执行仅一次生效）', 'persist 版本被并发写者抢先提交时抛 ConflictException'],
  },
  {
    boundary: '刷新并发（同 jti 并发 refresh 单飞轮换 + Redis 不可达 fail-closed）',
    file: 'modules/auth/refresh-rotation-race.spec.ts',
    mustContain: [
      '并发 5 个 refresh 同 jti：仅 1 个成功，其余 4 个 401',
      'revokeIfFirst 的 Redis 不可达 → 503 fail-closed',
    ],
  },
  {
    boundary: 'Key 轮换在途（轮换瞬间同 requestId 并发幂等）',
    file: 'modules/api-keys/fallback/ai-idempotency-race.spec.ts',
    mustContain: ['轮换瞬间同 requestId 并发 2 请求：仅 1 个到达供应商（executor 恰 1 次），另一个 409'],
  },
  {
    boundary: '重复发布去重（重发队列 jobId 在途幂等 + 终结拒绝假承接）',
    file: 'queue/publish-fallback.service.spec.ts',
    mustContain: [
      '同记录已有在途（waiting）重发任务：幂等承接，不重复入队（防重复发布）',
      '同记录首个重发任务已终结（failed）：拒绝假承接 → 全链失败 + failed 事件',
    ],
  },
  {
    boundary: '队列积压（publish-retry 退避未耗尽 throw 再退避 / 退避耗尽最终失败 + 双路告警）',
    file: 'queue/processors/publish-retry.processor.spec.ts',
    mustContain: [
      '非最终失败态：记录保持 queued + throw 触发 BullMQ 退避重试',
      '最终失败态：记录明确 failed + 原因 + 双路告警（系统广播 + 归属用户）',
      'attempt=3/3',
    ],
  },
  {
    boundary: '账号矩阵全组不健康挂起（suspended → pending，不再退避）',
    file: 'queue/processors/publish-retry.processor.spec.ts',
    mustContain: ['Task 3.4 全组不健康：账号矩阵返回 suspended → 记录 pending 挂起（不 throw 不再退避）'],
  },
  {
    boundary: '挂起 + 双路告警（禁止假成功）',
    file: 'modules/matrix/services/account-matrix-fallback.service.spec.ts',
    mustContain: ['唯一健康账号也被封 → suspended + 双路告警 + failed 事件'],
  },
  {
    boundary: 'pending IDOR 防存在性探测（存在但无权 与 已消费不存在 异常一致）',
    file: 'modules/sprite-assistant/services/pending-execution.service.spec.ts',
    mustContain: ['防存在性探测：同一 id"存在但无权"与"已被消费后不存在"异常完全一致'],
  },
  {
    boundary: '兜底矩阵骨架熔断/半开（冷却期 0 调用 + 半开探测恢复）',
    file: 'common/fallback/fallback-matrix.service.spec.ts',
    mustContain: [
      '冷却期内主链路执行器不被调用，直接依序走兜底链',
      '冷却期满半开探测成功 → recovered 事件 + 状态回 CLOSED',
    ],
  },
];

describe('5.1.2 边界覆盖清单（高频边界防回归索引，spec Wave 6 要求）', () => {
  it('边界索引本身完整：12 条边界全部登记', () => {
    expect(BOUNDARY_INDEX).toHaveLength(12);
  });

  for (const entry of BOUNDARY_INDEX) {
    it(`边界存在且命名可发现：${entry.boundary} → ${entry.file}`, () => {
      const filePath = path.resolve(__dirname, entry.file);
      expect(fs.existsSync(filePath)).toBe(true);
      const content = readSource(entry.file);
      for (const marker of entry.mustContain) {
        expect(content).toContain(marker);
      }
    });
  }
});

// ============================== 5.1.3 矩阵空格清剿（高危格集成风格用例） ==============================

/** 内层发布链 mock 成功结果（PUBLISH_CHANNEL oauth_api 形状，对齐既有 spec 模式） */
function innerPublished(accountId: string): FallbackOutcome<{ status: string; postId?: string; publishSource?: string }> {
  return {
    success: true,
    channel: 'oauth_api',
    degraded: false,
    value: { status: 'published', postId: `post-${accountId}`, publishSource: 'oauth_api' },
    traces: [],
    totalDurationMs: 10,
  };
}

/** 账号实体最小构造（对齐 account-matrix-fallback.service.spec.ts 的 makeAccount） */
function makeAccount(overrides: Partial<PlatformAccountEntity> & { id: string }): PlatformAccountEntity {
  return {
    platform: 'wechat_channel',
    bindingType: 'oauth',
    platformUserId: `uid-${overrides.id}`,
    platformUsername: `user-${overrides.id}`,
    displayName: `账号-${overrides.id}`,
    accessToken: 'tok',
    tokenExpiresAt: new Date(Date.now() + 86_400_000),
    cookieData: null,
    accountStatus: 'active',
    healthScore: 90,
    groupId: 'group-1',
    lastSyncAt: new Date(Date.now() - 3_600_000),
    createdBy: 'user-1',
    proxyConfig: {},
    metadata: {},
    ...overrides,
  } as PlatformAccountEntity;
}

describe('5.1.3 矩阵空格清剿：高危格代表性用例（mock 依赖层，断言挂起+告警而非假成功）', () => {
  let matrix: FallbackMatrixService;
  let matrixEvents: Array<Record<string, unknown>>;
  let explicitEvents: Array<Record<string, unknown>>;
  let accountsById: Map<string, PlatformAccountEntity>;
  let activeAccounts: PlatformAccountEntity[];
  let redisGet: jest.Mock;
  let redisSet: jest.Mock;
  let sendSystemAlert: jest.Mock;
  let notifyCreate: jest.Mock;
  let getProxyForAccount: jest.Mock;
  let service: AccountMatrixFallbackService;

  const buildService = (): AccountMatrixFallbackService => {
    const configGet = jest.fn((_key: string, defaultValue: number) => defaultValue);
    const accountRepo = {
      findOne: jest.fn(async ({ where }: { where: { id: string } }) => accountsById.get(where.id) ?? null),
      find: jest.fn(async ({ where }: { where: { accountStatus: string } }) =>
        where.accountStatus === 'active' ? activeAccounts : [],
      ),
      save: jest.fn(async (entity: unknown) => entity),
    };
    const fallbackEventRepo = {
      create: jest.fn((entity: unknown) => entity),
      save: jest.fn(async (entity: unknown) => {
        explicitEvents.push(entity as Record<string, unknown>);
        return entity;
      }),
    };
    return new AccountMatrixFallbackService(
      matrix,
      accountRepo as unknown as Repository<PlatformAccountEntity>,
      fallbackEventRepo as unknown as Repository<FallbackEventEntity>,
      { sendSystemAlert, create: notifyCreate } as unknown as NotificationService,
      { getProxyForAccount } as unknown as ProxyManagerService,
      { get: configGet } as never,
      { get: redisGet, set: redisSet } as unknown as Redis,
    );
  };

  beforeEach(() => {
    matrixEvents = [];
    explicitEvents = [];
    const matrixEventRepo = {
      create: jest.fn((entity: unknown) => entity),
      save: jest.fn(async (entity: unknown) => {
        matrixEvents.push(entity as Record<string, unknown>);
        return entity;
      }),
    };
    matrix = new FallbackMatrixService(matrixEventRepo as unknown as Repository<FallbackEventEntity>);
    accountsById = new Map();
    activeAccounts = [];
    redisGet = jest.fn(async () => null);
    redisSet = jest.fn(async () => 'OK');
    sendSystemAlert = jest.fn(async () => undefined);
    notifyCreate = jest.fn(async () => ({}) as never);
    getProxyForAccount = jest.fn(() => null);
    service = buildService();
    service.onModuleInit();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('banned×offline：原账号封禁 + 组内无候选 + Redis 不可达 → suspended 挂起 + 双路告警 + 发布执行器零调用（禁止假成功）', async () => {
    // 依赖态 offline：Redis 读写全部不可达（fail-open 口径不阻断判定链）
    const offlineError = new Error('redis offline');
    redisGet.mockRejectedValue(offlineError);
    redisSet.mockRejectedValue(offlineError);
    // 原账号封禁；组内无任何活跃候选
    accountsById.set('acc-banned', makeAccount({ id: 'acc-banned', accountStatus: 'banned' }));
    activeAccounts = [];
    getProxyForAccount.mockReturnValue(null);

    const executor = jest.fn(async () => innerPublished('never'));

    const result = await service.executePublishWithAccountFallback(
      { recordId: 'rec-bo-1', platform: 'wechat_channel', accountId: 'acc-banned', userId: 'user-1' },
      executor,
    );

    // 矩阵清剿核心断言：挂起而非假成功
    expect(result.suspended).toBe(true);
    expect(result.suspendReason).toContain('wechat_channel');
    expect(result.suspendReason).toContain('rec-bo-1');
    expect(result.outcome.success).toBe(false);
    expect(result.outcome.channel).toBeNull();
    expect(result.outcome.error).toBeInstanceOf(FallbackChainError);

    // banned×offline 短路语义：账号层挂起在内层发布链之前，发布执行器零调用
    expect(executor).not.toHaveBeenCalled();

    // 双路告警：系统广播 + 任务归属用户（offline 不影响告警调用本身）
    expect(sendSystemAlert).toHaveBeenCalledTimes(1);
    expect(sendSystemAlert).toHaveBeenCalledWith('账号矩阵发布任务挂起', expect.stringContaining('rec-bo-1'));
    expect(notifyCreate).toHaveBeenCalledWith(
      'user-1',
      'account_matrix_suspended',
      '发布任务挂起：全组账号不健康',
      expect.stringContaining('rec-bo-1'),
      expect.objectContaining({ recordId: 'rec-bo-1', platform: 'wechat_channel' }),
    );

    // 矩阵层 failed 事件（挂起即终态失败，事件可查）+ 服务层冷却事件（Redis 写失败 fail-open，事件仍落）
    expect(matrixEvents.some((e) => e.status === 'failed')).toBe(true);
    expect(explicitEvents.some((e) => e.status === 'triggered' && String(e.reason).includes('banned'))).toBe(true);
  });

  it('banned×offline：告警通道亦失败（sendSystemAlert reject）→ 挂起语义不变，不抛出、不转假成功', async () => {
    redisGet.mockRejectedValue(new Error('redis offline'));
    redisSet.mockRejectedValue(new Error('redis offline'));
    sendSystemAlert.mockRejectedValue(new Error('notify offline'));
    accountsById.set('acc-banned', makeAccount({ id: 'acc-banned', accountStatus: 'banned' }));
    activeAccounts = [];
    const executor = jest.fn(async () => innerPublished('never'));

    // 告警双路全部失败也不得把挂起变成异常抛出或假成功（失败仅记日志）
    const result = await service.executePublishWithAccountFallback(
      { recordId: 'rec-bo-2', platform: 'wechat_channel', accountId: 'acc-banned', userId: 'user-1' },
      executor,
    );

    expect(result.suspended).toBe(true);
    expect(result.outcome.success).toBe(false);
    expect(executor).not.toHaveBeenCalled();
    expect(sendSystemAlert).toHaveBeenCalledTimes(1);
    expect(notifyCreate).toHaveBeenCalledTimes(1);
  });

  it('oauth_expired：原账号 tokenExpiresAt 已过 → token_expired 冷却 900s + 改派组内健康账号成功（原账号未被使用）', async () => {
    // 原账号 active 但 OAuth token 已过期（assessAccountHealth 的 tokenExpiresAt 判定分支）
    accountsById.set(
      'acc-oauth',
      makeAccount({ id: 'acc-oauth', bindingType: 'oauth', tokenExpiresAt: new Date(Date.now() - 1_000) }),
    );
    // 组内健康候选（健康分最高）
    accountsById.set('acc-healthy', makeAccount({ id: 'acc-healthy', healthScore: 95 }));
    activeAccounts = [accountsById.get('acc-oauth') as PlatformAccountEntity, accountsById.get('acc-healthy') as PlatformAccountEntity];

    const usedAccountIds: string[] = [];
    const executor = jest.fn(async (account: PlatformAccountEntity) => {
      usedAccountIds.push(account.id);
      return innerPublished(account.id);
    });

    const result = await service.executePublishWithAccountFallback(
      { recordId: 'rec-oe-1', platform: 'wechat_channel', accountId: 'acc-oauth', userId: 'user-1' },
      executor,
    );

    // 改派成功：兜底通道 group_healthy_substitute 承接，原账号未被使用
    expect(result.suspended).toBe(false);
    expect(result.outcome.success).toBe(true);
    expect(result.outcome.channel).toBe('group_healthy_substitute');
    expect(result.outcome.degraded).toBe(true);
    expect(usedAccountIds).toEqual(['acc-healthy']);
    const value = result.outcome.value as { account: { id: string; reassigned: boolean } };
    expect(value.account.id).toBe('acc-healthy');
    expect(value.account.reassigned).toBe(true);

    // 原账号按 token_expired 类别打 900s 冷却（Redis TTL 实物口径）
    expect(redisSet).toHaveBeenCalledWith('account:cooldown:acc-oauth', 'token_expired', 'EX', 900);
  });
});
