import { INestApplicationContext, Logger } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { UserEntity } from '../database/entities/user.entity';
import { RoleEntity } from '../database/entities/role.entity';
import { UserRoleEntity } from '../database/entities/user-role.entity';

/**
 * 超管引导 — 在应用启动时通过环境变量创建唯一超级管理员账号。
 *
 * 安全策略:
 * 1. 凭据来自 BOOTSTRAP_SUPER_ADMIN_EMAIL/PASSWORD 环境变量,绝不硬编码
 * 2. 强密码校验:>=12 字符,含大小写字母+数字+符号
 * 3. bcrypt 哈希存储,成本因子 12
 * 4. 幂等:按 email 查询,超管已存在则跳过,不修改密码
 * 5. 生产环境 fail-closed:缺失变量或密码强度不足 -> 抛错退出(非零退出码)
 * 6. 开发环境 fail-open:缺失变量或密码强度不足 -> 仅日志 WARN,不阻止启动
 * 7. 日志仅输出 email,绝不输出密码明文
 */

const SUPER_ADMIN_ROLE_CODE = 'super_admin';
const BCRYPT_COST = 12;
const MIN_PASSWORD_LENGTH = 12;
/** username 冲突后缀尝试上限（base2..base100） */
const USERNAME_SUFFIX_LIMIT = 100;

const logger = new Logger('SuperAdminBootstrap');

const UPPERCASE_RE = /[A-Z]/;
const LOWERCASE_RE = /[a-z]/;
const DIGIT_RE = /\d/;
const SYMBOL_RE = /[^A-Za-z0-9]/;

interface PasswordValidation {
  valid: boolean;
  reason?: string;
}

function validatePasswordStrength(password: string): PasswordValidation {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return { valid: false, reason: `password must be at least ${MIN_PASSWORD_LENGTH} characters` };
  }
  if (!UPPERCASE_RE.test(password)) {
    return { valid: false, reason: 'password must contain an uppercase letter' };
  }
  if (!LOWERCASE_RE.test(password)) {
    return { valid: false, reason: 'password must contain a lowercase letter' };
  }
  if (!DIGIT_RE.test(password)) {
    return { valid: false, reason: 'password must contain a digit' };
  }
  if (!SYMBOL_RE.test(password)) {
    return { valid: false, reason: 'password must contain a symbol' };
  }
  return { valid: true };
}

function readBootstrapConfig(): { email: string | undefined; password: string | undefined } {
  return {
    email: process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL,
    password: process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD,
  };
}

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

async function createSuperAdmin(
  app: INestApplicationContext,
  email: string,
  password: string,
): Promise<void> {
  const userRepo = app.get(getRepositoryToken(UserEntity));
  const existing = await userRepo.findOne({ where: { email } });
  if (existing) {
    logger.log(`super admin already exists, skip (email=${email})`);
    return;
  }
  const roleRepo = app.get(getRepositoryToken(RoleEntity));
  const superAdminRole = await roleRepo.findOne({ where: { code: SUPER_ADMIN_ROLE_CODE } });
  if (!superAdminRole) {
    throw new Error(
      `super_admin role not found (code=${SUPER_ADMIN_ROLE_CODE}); run roles seed first`,
    );
  }
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  // 2026-08-23 P2：username 取邮箱前缀查重，冲突自动追加数字后缀直至可用
  // （此前直接取前缀，与既有用户撞 username 会因唯一约束导致启动失败）
  const baseUsername = email.split('@')[0] ?? email;
  const username = await resolveAvailableUsername(userRepo, baseUsername);
  const user = userRepo.create({
    username,
    email,
    passwordHash,
    displayName: 'Super Admin',
    isActive: true,
    userRoles: [
      Object.assign(new UserRoleEntity(), {
        role: superAdminRole,
        assignedBy: 'system',
      }),
    ],
  });
  await userRepo.save(user);
  logger.log(`bootstrap super admin created (email=${email})`);
}

/** 用户名查重：base 冲突时追加 2..N 数字后缀，超过上限视为异常拒绝创建 */
async function resolveAvailableUsername(
  userRepo: { findOne: (opts: { where: { username: string } }) => Promise<unknown> },
  base: string,
): Promise<string> {
  if (!(await userRepo.findOne({ where: { username: base } }))) {
    return base;
  }
  for (let suffix = 2; suffix <= USERNAME_SUFFIX_LIMIT; suffix++) {
    const candidate = `${base}${suffix}`;
    if (!(await userRepo.findOne({ where: { username: candidate } }))) {
      logger.warn(`username '${base}' 已被占用，使用 '${candidate}'`);
      return candidate;
    }
  }
  throw new Error(`unable to resolve available username from '${base}' (tried ${USERNAME_SUFFIX_LIMIT} variants)`);
}

/**
 * 启动时调用:依据环境变量引导创建超管。
 * 生产环境缺失变量或密码强度不足会抛错,导致进程以非零退出码退出。
 */
export async function superAdminBootstrap(app: INestApplicationContext): Promise<void> {
  const isProd = isProduction();
  const { email, password } = readBootstrapConfig();

  if (!email || !password) {
    const message = 'BOOTSTRAP_SUPER_ADMIN_EMAIL or BOOTSTRAP_SUPER_ADMIN_PASSWORD not set';
    if (isProd) {
      logger.error(`${message}; refusing to start in production`);
      throw new Error(message);
    }
    logger.warn(`${message}; skipping super admin bootstrap in development`);
    return;
  }

  const strength = validatePasswordStrength(password);
  if (!strength.valid) {
    const reason = strength.reason ?? 'password strength insufficient';
    if (isProd) {
      logger.error(`bootstrap password rejected: ${reason}; refusing to start in production`);
      throw new Error(`bootstrap password rejected: ${reason}`);
    }
    logger.warn(`bootstrap password rejected: ${reason}; skipping in development`);
    return;
  }

  await createSuperAdmin(app, email, password);
}
