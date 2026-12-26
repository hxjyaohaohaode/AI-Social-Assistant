import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const file = fileURLToPath(new URL('../.env.social.local', import.meta.url));
const action = process.argv[2];
const commands = {
  up: ['up', '-d', '--build', '--wait', '--wait-timeout', '240'],
  down: ['down'],
  status: ['ps'],
};

if (!Object.hasOwn(commands, action)) throw new Error('Expected up, down or status');
if (action === 'up' && !existsSync(file)) {
  const keys = [
    'DB_PASSWORD', 'STORAGE_PASSWORD', 'BRIDGE_TOKEN', 'BRIDGE_WEBHOOK',
    'JWT', 'JWT_REFRESH', 'ENCRYPTION_KEY', 'CUSTOMER_WEBHOOK', 'OAUTH_STATE',
  ];
  const entries = keys.map((key) => `SOCIAL_${key}=${randomBytes(32).toString('hex')}`);
  entries.push(
    'SOCIAL_COOKIE_KEY=' + randomBytes(32).toString('base64'),
    'SOCIAL_ADMIN_PASSWORD=Local!' + randomBytes(10).toString('hex') + '5',
    'SOCIAL_PORT=8000',
  );
  writeFileSync(file, entries.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
}

const result = spawnSync('docker', [
  'compose', '--env-file', file, '-f', 'compose.local.yaml', ...commands[action],
], { cwd: root, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
if (action === 'up' && !process.exitCode) {
  console.log('本地账号 localadmin，密码见 .env.social.local 中的 SOCIAL_ADMIN_PASSWORD。');
}
