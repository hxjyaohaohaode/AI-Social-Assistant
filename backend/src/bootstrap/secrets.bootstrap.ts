import { Logger } from '@nestjs/common';
import { readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

const logger = new Logger('SecretsBootstrap');

const CREDENTIAL_PATTERNS: readonly RegExp[] = [
  /^token\.txt$/i,
  /\.jwt$/i,
  /\.token$/i,
  /\.key$/i,
  /\.pem$/i,
];

const SKIP_DIRS: ReadonlySet<string> = new Set<string>([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.cache',
  '.umi',
  '.umi-production',
  'coverage',
]);

const MAX_SCAN_DEPTH = 3;

/**
 * P1-06: 已知的开发示例值黑名单。
 *
 * 设计意图：生产环境不得使用任何在文档/示例/.env.example 中出现过的弱密钥，
 * 避免开发者直接复制粘贴导致生产环境被攻破。命中黑名单即拒绝启动。
 */
const KNOWN_DEV_JWT_SECRETS: readonly string[] = [
  'your-secret-key-here',
  'dev-secret-key',
  'change-me-in-production',
  'super-secret-jwt-key-change-in-production',
  'jwt-secret-key',
];

function validateJwtSecret(): void {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set and >=32 bytes');
  }
  if (
    process.env.NODE_ENV === 'production' &&
    KNOWN_DEV_JWT_SECRETS.includes(jwtSecret)
  ) {
    throw new Error('JWT_SECRET must not be a known dev value in production');
  }
}

function validateEncryptionKey(): void {
  const encryptionKey = process.env.ENCRYPTION_KEY;
  if (!encryptionKey || encryptionKey.length < 32) {
    throw new Error('ENCRYPTION_KEY must be set and >=32 bytes');
  }
}

function isCredentialFile(filename: string): boolean {
  return CREDENTIAL_PATTERNS.some((pattern: RegExp) => pattern.test(filename));
}

function scanDirectory(
  dir: string,
  rootDir: string,
  currentDepth: number,
  results: string[],
): void {
  if (currentDepth > MAX_SCAN_DEPTH) {
    return;
  }
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) {
      continue;
    }
    const fullPath: string = join(dir, entry);
    let stats: ReturnType<typeof statSync>;
    try {
      stats = statSync(fullPath);
    } catch {
      continue;
    }
    if (stats.isDirectory()) {
      scanDirectory(fullPath, rootDir, currentDepth + 1, results);
    } else if (stats.isFile() && isCredentialFile(entry)) {
      const rel: string = relative(rootDir, fullPath).replace(/\\/g, '/');
      results.push(rel);
    }
  }
}

export function scanCredentialFiles(rootDir: string): string[] {
  const detected: string[] = [];
  scanDirectory(rootDir, rootDir, 0, detected);
  return detected.sort();
}

export async function secretsBootstrap(): Promise<void> {
  // P1-06: Fail-Closed 密钥校验优先于凭据文件扫描
  // 设计意图：密钥缺失/不足是比凭据文件遗留更严重的失败，应最先失败以阻止启动
  validateJwtSecret();
  const refreshSecret = process.env.JWT_REFRESH_SECRET;
  if (!refreshSecret || refreshSecret.trim().length < 32) {
    throw new Error('JWT_REFRESH_SECRET must be set and >=32 bytes');
  }
  if (refreshSecret === process.env.JWT_SECRET) {
    throw new Error('JWT_REFRESH_SECRET must be different from JWT_SECRET');
  }
  validateEncryptionKey();

  // P2-02: 凭据文件扫描(检测仓库中遗留的 token.txt / *.jwt / *.key 等)
  const rootDir: string = process.cwd();
  const detected: string[] = scanCredentialFiles(rootDir);
  if (detected.length === 0) {
    logger.log('credential scan complete, no credential files detected');
    return;
  }
  for (const file of detected) {
    logger.warn(`credential file detected: ${file}`);
  }
}
