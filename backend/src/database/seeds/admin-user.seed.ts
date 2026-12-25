import { DataSource } from 'typeorm';
import { UserEntity } from '../entities/user.entity';
import { RoleEntity } from '../entities/role.entity';
import { UserRoleEntity } from '../entities/user-role.entity';
import * as bcrypt from 'bcrypt';

const BCRYPT_COST = 12;
const MIN_PASSWORD_LENGTH = 12;
const UPPERCASE_RE = /[A-Z]/;
const LOWERCASE_RE = /[a-z]/;
const DIGIT_RE = /\d/;
const SYMBOL_RE = /[^A-Za-z0-9]/;

function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return `password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (!UPPERCASE_RE.test(password)) return 'password must contain an uppercase letter';
  if (!LOWERCASE_RE.test(password)) return 'password must contain a lowercase letter';
  if (!DIGIT_RE.test(password)) return 'password must contain a digit';
  if (!SYMBOL_RE.test(password)) return 'password must contain a symbol';
  return null;
}

/**
 * 通过环境变量引导创建超管账号（CLI 种子入口，由 `npm run seed` 调用）。
 *
 * 与 super-admin.bootstrap.ts 行为一致：
 * - 凭据来自 BOOTSTRAP_SUPER_ADMIN_EMAIL/PASSWORD 环境变量
 * - 强密码校验（≥12 字符，含大小写字母+数字+符号）
 * - bcrypt 成本因子 12
 * - 幂等：按 email 查询，已存在则跳过
 * - 缺失变量或密码强度不足：抛错（CLI 种子为开发者手动执行，不做 fail-open）
 *
 * 此函数不在应用启动流程中。应用启动时的超管引导由 superAdminBootstrap 完成。
 */
export const seedAdminUser = async (dataSource: DataSource): Promise<void> => {
  const email = process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL;
  const password = process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error(
      'BOOTSTRAP_SUPER_ADMIN_EMAIL or BOOTSTRAP_SUPER_ADMIN_PASSWORD not set; cannot seed super admin',
    );
  }

  const reason = validatePasswordStrength(password);
  if (reason) {
    throw new Error(`bootstrap password rejected: ${reason}`);
  }

  const userRepo = dataSource.getRepository(UserEntity);
  const roleRepo = dataSource.getRepository(RoleEntity);

  const existing = await userRepo.findOne({ where: { email } });
  if (existing) {
    return;
  }

  const superAdminRole = await roleRepo.findOne({ where: { code: 'super_admin' } });
  if (!superAdminRole) {
    throw new Error('super_admin role not found. Run roles seed first.');
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  const username = email.split('@')[0] ?? email;
  const admin = userRepo.create({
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

  await userRepo.save(admin);
};
