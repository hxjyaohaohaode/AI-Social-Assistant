import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { MatrixAccountService } from './matrix-account.service';
import { PlatformAccountEntity } from '../entities/platform-account.entity';

/**
 * 2026-08-23 IDOR / mass assignment 回归：
 * - 非 owner 对账号的写操作一律 403
 * - super_admin（roleCodes）旁路
 * - create/update 白名单剔除服务端字段（healthScore/createdBy/accountStatus 等）
 * - persistAccount 与 updateAccount 加密口径统一（明文凭证入库前补加密）
 */
describe('MatrixAccountService - ownership & mass assignment', () => {
    let service: MatrixAccountService;
    let accountRepo: {
        create: jest.Mock;
        save: jest.Mock;
        findOne: jest.Mock;
        remove: jest.Mock;
    };
    let securityService: { encrypt: jest.Mock; decrypt: jest.Mock };
    let operationLogService: { writeOperationLog: jest.Mock };

    const owner = { id: 'user-1', roleCodes: [] as string[] };
    const attacker = { id: 'attacker', roleCodes: [] as string[] };
    const superAdmin = { id: 'admin', roleCodes: ['super_admin'] };

    const accountOf = (overrides: Partial<PlatformAccountEntity> = {}) =>
        ({
            id: 'acc-1',
            platform: 'douyin',
            createdBy: owner.id,
            healthScore: 100,
            bindingType: 'manual',
            ...overrides,
        }) as PlatformAccountEntity;

    beforeEach(() => {
        accountRepo = {
            create: jest.fn((x) => x),
            save: jest.fn(async (x) => x),
            findOne: jest.fn(),
            remove: jest.fn(async () => undefined),
        };
        securityService = {
            encrypt: jest.fn((plain: string) => `00enc:${plain}`),
            decrypt: jest.fn(),
        };
        operationLogService = { writeOperationLog: jest.fn(async () => undefined) };
        service = new MatrixAccountService(
            accountRepo as never,
            securityService as never,
            {} as never,
            operationLogService as never,
            // 2026-08-25 Cookie 池贯通桥：HttpService/ConfigService 以桩注入，
            // forwardCookieToPythonBridge 内部异常被捕获，不影响既有断言
            { axiosRef: { post: jest.fn(async () => ({ data: { code: 200 } })) } } as never,
            { get: jest.fn(() => undefined) } as never,
        );
    });

    it('非 owner 更新账号 → 403', async () => {
        accountRepo.findOne.mockResolvedValue(accountOf());
        await expect(service.updateAccount('acc-1', { displayName: 'hack' }, attacker)).rejects.toThrow(
            ForbiddenException,
        );
    });

    it('非 owner 删除账号 → 403', async () => {
        accountRepo.findOne.mockResolvedValue(accountOf());
        await expect(service.removeAccount('acc-1', attacker)).rejects.toThrow(ForbiddenException);
    });

    it('非 owner 绑定 Cookie → 403', async () => {
        accountRepo.findOne.mockResolvedValue(accountOf());
        await expect(service.bindCookie('acc-1', 'sid=xxx', attacker)).rejects.toThrow(ForbiddenException);
    });

    it('非 owner 解绑凭证 → 403', async () => {
        accountRepo.findOne.mockResolvedValue(accountOf());
        await expect(service.unbindAccount('acc-1', attacker)).rejects.toThrow(ForbiddenException);
    });

    it('owner 更新成功；super_admin 旁路可更新他人账号', async () => {
        const acc = accountOf();
        accountRepo.findOne.mockResolvedValue(acc);
        await service.updateAccount('acc-1', { displayName: 'renamed' }, owner);
        expect(acc.displayName).toBe('renamed');

        const other = accountOf();
        accountRepo.findOne.mockResolvedValue(other);
        await service.updateAccount('acc-1', { displayName: 'admin-op' }, superAdmin);
        expect(other.displayName).toBe('admin-op');
    });

    it('createAccount 白名单：healthScore/createdBy/accountStatus 不可由客户端写入', async () => {
        const saved = await service.createAccount(
            {
                platform: 'xiaohongshu',
                platformUsername: 'brand',
                healthScore: -100,
                createdBy: attacker.id,
                accountStatus: 'active',
            } as Partial<PlatformAccountEntity>,
            owner.id,
        );
        expect(saved.healthScore).toBeUndefined();
        expect(saved.createdBy).toBe(owner.id);
        expect(saved.accountStatus).toBeUndefined();
    });

    it('updateAccount 白名单：platform 与 healthScore 不可改，凭证加密后保存', async () => {
        const acc = accountOf({ accessToken: null });
        accountRepo.findOne.mockResolvedValue(acc);
        await service.updateAccount(
            'acc-1',
            {
                platform: 'wechat_channel',
                healthScore: 1,
                accessToken: 'plaintext-token',
            } as Partial<PlatformAccountEntity>,
            owner,
        );
        expect(acc.platform).toBe('douyin');
        expect(acc.healthScore).toBe(100);
        expect(acc.accessToken).toBe('00enc:plaintext-token');
        expect(acc.bindingType).toBe('oauth');
    });

    it('persistAccount 明文凭证补加密，密文原样保留（口径统一）', async () => {
        const acc = accountOf({ accessToken: 'plain-token', refreshToken: 'aa'.repeat(16) + ':' + 'bb'.repeat(16) + ':ccdd' });
        await service.persistAccount(acc);
        expect(acc.accessToken).toBe('00enc:plain-token');
        expect(acc.refreshToken).toMatch(/^[0-9a-f]{32}:[0-9a-f]{32}:[0-9a-f]+$/);
    });

    it('createAccount 缺少 platform → 400', async () => {
        await expect(service.createAccount({ platformUsername: 'x' } as Partial<PlatformAccountEntity>, owner.id)).rejects.toThrow(
            BadRequestException,
        );
    });
});
