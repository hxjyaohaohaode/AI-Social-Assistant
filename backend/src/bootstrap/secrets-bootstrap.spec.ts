import { Logger } from '@nestjs/common';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { scanCredentialFiles, secretsBootstrap } from './secrets.bootstrap';

describe('secrets.bootstrap', () => {
  describe('scanCredentialFiles', () => {
    it('应识别 token.txt 凭据文件', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'secrets-test-'));
      try {
        writeFileSync(join(tmp, 'token.txt'), 'fake-jwt');
        const detected = scanCredentialFiles(tmp);
        expect(detected).toEqual(['token.txt']);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    });

    it('应识别 .jwt/.token/.key/.pem 扩展名', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'secrets-test-'));
      try {
        writeFileSync(join(tmp, 'a.jwt'), 'x');
        writeFileSync(join(tmp, 'b.token'), 'x');
        writeFileSync(join(tmp, 'c.key'), 'x');
        writeFileSync(join(tmp, 'd.pem'), 'x');
        writeFileSync(join(tmp, 'normal.txt'), 'x');
        const detected = scanCredentialFiles(tmp);
        expect(detected.sort()).toEqual(['a.jwt', 'b.token', 'c.key', 'd.pem']);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    });

    it('应跳过 node_modules/.git/dist 等目录', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'secrets-test-'));
      try {
        mkdirSync(join(tmp, 'node_modules'));
        mkdirSync(join(tmp, '.git'));
        mkdirSync(join(tmp, 'dist'));
        writeFileSync(join(tmp, 'node_modules', 'hidden.jwt'), 'x');
        writeFileSync(join(tmp, '.git', 'hidden.key'), 'x');
        writeFileSync(join(tmp, 'dist', 'hidden.pem'), 'x');
        writeFileSync(join(tmp, 'visible.txt'), 'x');
        const detected = scanCredentialFiles(tmp);
        expect(detected).toEqual([]);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    });

    it('应递归扫描子目录(深度 ≤3)', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'secrets-test-'));
      try {
        mkdirSync(join(tmp, 'sub1'));
        mkdirSync(join(tmp, 'sub1', 'sub2'));
        writeFileSync(join(tmp, 'sub1', 'sub2', 'deep.jwt'), 'x');
        const detected = scanCredentialFiles(tmp);
        expect(detected).toEqual(['sub1/sub2/deep.jwt']);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    });

    it('空目录应返回空数组', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'secrets-test-'));
      try {
        const detected = scanCredentialFiles(tmp);
        expect(detected).toEqual([]);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    });

    it('文件名大小写不敏感(TOKEN.TXT 也应识别)', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'secrets-test-'));
      try {
        writeFileSync(join(tmp, 'TOKEN.TXT'), 'x');
        writeFileSync(join(tmp, 'Cert.KEY'), 'x');
        const detected = scanCredentialFiles(tmp);
        expect(detected.sort()).toEqual(['Cert.KEY', 'TOKEN.TXT']);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    });
  });

  describe('secretsBootstrap', () => {
    let logWarnSpy: jest.SpyInstance;
    let logInfoSpy: jest.SpyInstance;
    let originalCwd: string;
    let originalJwtSecret: string | undefined;
    let originalRefreshSecret: string | undefined;
    let originalEncryptionKey: string | undefined;
    let originalNodeEnv: string | undefined;

    // P1-06: 合法密钥示例(≥32 字节,且不在 KNOWN_DEV_JWT_SECRETS 黑名单中)
    // 仅用于测试,生产环境必须使用 openssl rand -base64 48 生成
    const VALID_JWT_SECRET = 'p1-06-test-jwt-secret-with-sufficient-length-for-validation-pass';
    const VALID_ENCRYPTION_KEY = 'p1-06-test-encryption-key-with-sufficient-length-for-validation';

    beforeEach(() => {
      logWarnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      logInfoSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      originalCwd = process.cwd();
      originalJwtSecret = process.env.JWT_SECRET;
      originalRefreshSecret = process.env.JWT_REFRESH_SECRET;
      process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-independent-from-access';
      originalEncryptionKey = process.env.ENCRYPTION_KEY;
      originalNodeEnv = process.env.NODE_ENV;
      // 默认设置合法密钥,确保现有"凭据扫描"测试不受 P1-06 校验影响
      process.env.JWT_SECRET = VALID_JWT_SECRET;
      process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
      process.env.NODE_ENV = 'development';
    });

    afterEach(() => {
      logWarnSpy.mockRestore();
      logInfoSpy.mockRestore();
      process.chdir(originalCwd);
      if (originalJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = originalJwtSecret;
      }
      if (originalRefreshSecret === undefined) delete process.env.JWT_REFRESH_SECRET;
      else process.env.JWT_REFRESH_SECRET = originalRefreshSecret;
      if (originalEncryptionKey === undefined) {
        delete process.env.ENCRYPTION_KEY;
      } else {
        process.env.ENCRYPTION_KEY = originalEncryptionKey;
      }
      if (originalNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = originalNodeEnv;
      }
    });

    it('检测到凭据文件时应输出 WARN 日志', async () => {
      const tmp = mkdtempSync(join(tmpdir(), 'secrets-cwd-'));
      try {
        writeFileSync(join(tmp, 'token.txt'), 'fake');
        process.chdir(tmp);
        await secretsBootstrap();
        expect(logWarnSpy).toHaveBeenCalled();
        const warnMsg = logWarnSpy.mock.calls[0][0] as string;
        expect(warnMsg).toContain('credential file detected');
        expect(warnMsg).toContain('token.txt');
      } finally {
        // Windows: 必须先切回原 cwd 才能删除被 chdir 占用的 tmp 目录
        process.chdir(originalCwd);
        rmSync(tmp, { recursive: true, force: true });
      }
    });

    it('未检测到凭据文件时应输出 INFO 完成日志', async () => {
      const tmp = mkdtempSync(join(tmpdir(), 'secrets-clean-'));
      try {
        process.chdir(tmp);
        await secretsBootstrap();
        expect(logInfoSpy).toHaveBeenCalled();
        const infoMsg = logInfoSpy.mock.calls[0][0] as string;
        expect(infoMsg).toContain('no credential files detected');
      } finally {
        process.chdir(originalCwd);
        rmSync(tmp, { recursive: true, force: true });
      }
    });

    // -------- P1-06: Fail-Closed 密钥管理 4 场景 --------

    it.each([undefined, 'short', VALID_JWT_SECRET])(
      '缺失、过短或与访问令牌共用密钥时拒绝启动 (%#)',
      async (value) => {
        if (value === undefined) delete process.env.JWT_REFRESH_SECRET;
        else process.env.JWT_REFRESH_SECRET = value;
        await expect(secretsBootstrap()).rejects.toThrow('JWT_REFRESH_SECRET');
      },
    );

    it('P1-06 场景1: JWT_SECRET 缺失时应拒绝启动', async () => {
      delete process.env.JWT_SECRET;
      await expect(secretsBootstrap()).rejects.toThrow(
        'JWT_SECRET must be set and >=32 bytes',
      );
    });

    it('P1-06 场景2: JWT_SECRET 长度不足(<32 字节)时应拒绝启动', async () => {
      process.env.JWT_SECRET = 'too-short-secret'; // 16 字节
      await expect(secretsBootstrap()).rejects.toThrow(
        'JWT_SECRET must be set and >=32 bytes',
      );
    });

    it('P1-06 场景3: 生产环境 JWT_SECRET 等于已知开发示例值时应拒绝启动', async () => {
      process.env.NODE_ENV = 'production';
      // 使用黑名单中的值,长度 ≥32 以绕过长度校验进入黑名单校验
      process.env.JWT_SECRET = 'super-secret-jwt-key-change-in-production'; // 39 字节
      await expect(secretsBootstrap()).rejects.toThrow(
        'JWT_SECRET must not be a known dev value in production',
      );
    });

    it('P1-06 场景4: 合法 JWT_SECRET(≥32 字节且非开发示例值)应启动成功', async () => {
      // 切到空 tmp 目录避免被实际仓库中的凭据文件干扰
      const tmp = mkdtempSync(join(tmpdir(), 'secrets-valid-'));
      try {
        process.chdir(tmp);
        process.env.JWT_SECRET = VALID_JWT_SECRET;
        process.env.ENCRYPTION_KEY = VALID_ENCRYPTION_KEY;
        process.env.NODE_ENV = 'production';
        await expect(secretsBootstrap()).resolves.not.toThrow();
        // 启动成功应输出"无凭据文件"INFO 日志
        expect(logInfoSpy).toHaveBeenCalled();
      } finally {
        process.chdir(originalCwd);
        rmSync(tmp, { recursive: true, force: true });
      }
    });

    it('P1-06 补充: ENCRYPTION_KEY 缺失时应拒绝启动', async () => {
      delete process.env.ENCRYPTION_KEY;
      await expect(secretsBootstrap()).rejects.toThrow(
        'ENCRYPTION_KEY must be set and >=32 bytes',
      );
    });

    it('P1-06 补充: ENCRYPTION_KEY 长度不足时应拒绝启动', async () => {
      process.env.ENCRYPTION_KEY = 'short-key'; // 9 字节
      await expect(secretsBootstrap()).rejects.toThrow(
        'ENCRYPTION_KEY must be set and >=32 bytes',
      );
    });

    it('P1-06 补充: 开发环境允许使用黑名单中的弱密钥(仅 WARN 不 FAIL)', async () => {
      // 开发环境不强制黑名单校验,允许开发者用示例值快速跑通本地启动
      // 设计意图:黑名单仅在生产环境构成 fail-closed,开发环境宽松以降低本地调试门槛
      process.env.NODE_ENV = 'development';
      process.env.JWT_SECRET = 'super-secret-jwt-key-change-in-production'; // 黑名单值,但 ≥32 字节
      const tmp = mkdtempSync(join(tmpdir(), 'secrets-dev-weak-'));
      try {
        process.chdir(tmp);
        await expect(secretsBootstrap()).resolves.not.toThrow();
      } finally {
        process.chdir(originalCwd);
        rmSync(tmp, { recursive: true, force: true });
      }
    });
  });
});
