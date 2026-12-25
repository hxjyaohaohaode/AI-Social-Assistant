#!/usr/bin/env node
/**
 * Task 6.4.3 / H-07 / E9：根 render.yaml（Render Blueprint）必需环境变量集合检查。
 *
 * 设计意图：
 *   1. backend/render.yaml 落后副本已删除（H-07），根 render.yaml 是唯一权威——
 *      本脚本作为 CI 门禁防止未来 Blueprint 演进时误删启动必需变量（fail-fast）。
 *   2. 必需集合以后端 fail-closed 校验点实查为准（2026-08-14 核实）：
 *      - DATABASE_URL                config/database.config.ts:114（缺失即抛错）
 *      - REDIS_URL                   config/redis.config.ts:33（fail-closed）
 *      - JWT_SECRET / JWT_REFRESH_SECRET / ENCRYPTION_KEY
 *                                    bootstrap/secrets.bootstrap.ts:44/56、config/security.config.ts:25
 *      - BOOTSTRAP_SUPER_ADMIN_EMAIL / BOOTSTRAP_SUPER_ADMIN_PASSWORD
 *                                    bootstrap/super-admin.bootstrap.ts:113
 *      - OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET / OSS_BUCKET / OSS_REGION
 *                                    modules/storage/oss.service.ts:47
 *      - CORS_ALLOWED_ORIGINS        main.ts:66-85（禁 '*'）
 *      - CUSTOMER_SERVICE_WEBHOOK_SECRET
 *                                    modules/customer-service/customer-service.module.ts:65-87
 *      - OAUTH_STATE_SECRET          modules/platform-adapter/utils/oauth-state.util.ts:193-204
 *      - COOKIE_AUTO_INTERNAL_TOKEN + (COOKIE_AUTO_BASE_URL 或 COOKIE_AUTO_HOSTPORT 二选一)
 *                                    modules/cookie-bridge/services/http-client.service.ts:62-68
 *   3. YAML 解析策略：优先复用 backend/frontend node_modules 中已有的 js-yaml（umi/nest
 *      依赖树自带，不新增依赖）；两处均不可用时回退到手写行级状态机解析（仅提取
 *      backend 服务的 envVars 键名，精确缩进匹配，天然避开 fromService/fromDatabase
 *      内嵌 name:/type: 字段的干扰——这是粗切片解析的真实踩坑点）。
 *
 * 信息时效：截至 2026-08-14，基于 Render Blueprint 规范 https://render.com/docs/blueprint-spec
 * 限制：仅校验键名存在性，不校验值语义（长度/黑名单由后端启动时 fail-closed 校验）。
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RENDER_YAML_PATH = join(REPO_ROOT, 'render.yaml');
const BACKEND_SERVICE_NAME = 'shunshi-backend';

/** 单值必需变量（缺失任何一个即 fail） */
const REQUIRED_ENV_KEYS = [
  'DATABASE_URL',
  'REDIS_URL',
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
  'ENCRYPTION_KEY',
  'BOOTSTRAP_SUPER_ADMIN_EMAIL',
  'BOOTSTRAP_SUPER_ADMIN_PASSWORD',
  'OSS_ACCESS_KEY_ID',
  'OSS_ACCESS_KEY_SECRET',
  'OSS_BUCKET',
  'OSS_REGION',
  'CORS_ALLOWED_ORIGINS',
  'CUSTOMER_SERVICE_WEBHOOK_SECRET',
  'OAUTH_STATE_SECRET',
  'COOKIE_AUTO_INTERNAL_TOKEN',
];

/** 二选一必需组：cookie-bridge 生产启动要求 BASE_URL 与 HOSTPORT 至少其一 */
const EITHER_OR_GROUPS = [
  { keys: ['COOKIE_AUTO_BASE_URL', 'COOKIE_AUTO_HOSTPORT'], reason: 'cookie-bridge http-client.service.ts:68 二选一' },
];

/** 尝试从 backend / frontend 的 node_modules 解析 js-yaml（不新增根依赖） */
async function loadJsYaml() {
  const { createRequire } = await import('node:module');
  for (const workspaceDir of ['backend', 'frontend']) {
    try {
      const requireFromWorkspace = createRequire(join(REPO_ROOT, workspaceDir, 'package.json'));
      return { yaml: requireFromWorkspace('js-yaml'), source: `js-yaml (${workspaceDir}/node_modules)` };
    } catch {
      // 该 workspace 未安装依赖，尝试下一个
    }
  }
  return null;
}

/**
 * 手写行级状态机解析（js-yaml 不可用时的回退路径）。
 * render.yaml 缩进约定（YAML list item "- " 占 2 字符，字段对齐 4 空格）：
 *   service 条目 2 空格 + "- type:"；service 字段 4 空格（name:/envVars:）；
 *   envVars 条目 6 空格 + "- key: NAME"；内嵌 fromService/fromDatabase 的
 *   name:/type: 字段缩进 >=10 空格，不会误匹配。
 */
export function parseBackendEnvKeysFallback(yamlText) {
  const collectedKeys = new Set();
  const lines = yamlText.split(/\r?\n/);
  let currentServiceName = null;
  let insideBackendEnvVars = false;

  for (const rawLine of lines) {
    if (/^  - type:\s*\S+/.test(rawLine)) {
      currentServiceName = null;
      insideBackendEnvVars = false;
      continue;
    }
    const serviceNameMatch = rawLine.match(/^    name:\s*(\S+)\s*$/);
    if (serviceNameMatch) {
      currentServiceName = serviceNameMatch[1];
      continue;
    }
    if (currentServiceName === BACKEND_SERVICE_NAME && /^    envVars:\s*$/.test(rawLine)) {
      insideBackendEnvVars = true;
      continue;
    }
    if (insideBackendEnvVars) {
      const envKeyMatch = rawLine.match(/^      - key:\s*([A-Za-z_][A-Za-z0-9_]*)\s*$/);
      if (envKeyMatch) {
        collectedKeys.add(envKeyMatch[1]);
        continue;
      }
      // 缩进回到 service 字段层级（4 空格且非列表项）→ envVars 块结束
      if (/^ {4}\S/.test(rawLine)) {
        insideBackendEnvVars = false;
      }
    }
  }
  return collectedKeys;
}

/** 用 js-yaml 精确解析 backend 服务的 envVars 键集合 */
function parseBackendEnvKeysWithYaml(yaml, yamlText) {
  const blueprint = yaml.load(yamlText);
  if (!blueprint || !Array.isArray(blueprint.services)) {
    throw new Error('render.yaml 解析失败：缺少 services 数组');
  }
  const backendService = blueprint.services.find(
    (service) => service && service.name === BACKEND_SERVICE_NAME,
  );
  if (!backendService || !Array.isArray(backendService.envVars)) {
    throw new Error(`render.yaml 中未找到服务 ${BACKEND_SERVICE_NAME} 的 envVars 列表`);
  }
  return new Set(backendService.envVars.map((entry) => entry && entry.key).filter(Boolean));
}

async function main() {
  let yamlText;
  try {
    yamlText = readFileSync(RENDER_YAML_PATH, 'utf8');
  } catch (readError) {
    console.error(`[render:check] 无法读取 ${RENDER_YAML_PATH}: ${readError.message}`);
    process.exit(1);
  }

  let backendEnvKeys;
  const jsYamlLoader = await loadJsYaml();
  if (jsYamlLoader) {
    backendEnvKeys = parseBackendEnvKeysWithYaml(jsYamlLoader.yaml, yamlText);
    console.log(`[render:check] 解析器：${jsYamlLoader.source}`);
  } else {
    backendEnvKeys = parseBackendEnvKeysFallback(yamlText);
    console.log('[render:check] 解析器：行级 fallback（js-yaml 不可用）');
  }
  console.log(`[render:check] 服务 ${BACKEND_SERVICE_NAME} envVars 共 ${backendEnvKeys.size} 个`);

  const missingKeys = REQUIRED_ENV_KEYS.filter((key) => !backendEnvKeys.has(key));
  const unsatisfiedGroups = EITHER_OR_GROUPS.filter(
    (group) => !group.keys.some((key) => backendEnvKeys.has(key)),
  );

  for (const key of REQUIRED_ENV_KEYS) {
    const status = backendEnvKeys.has(key) ? 'PASS' : 'FAIL';
    console.log(`  [${status}] ${key}`);
  }
  for (const group of EITHER_OR_GROUPS) {
    const provided = group.keys.filter((key) => backendEnvKeys.has(key));
    const status = provided.length > 0 ? 'PASS' : 'FAIL';
    console.log(`  [${status}] ${group.keys.join(' | ')}（${group.reason}，已提供: ${provided.join(', ') || '无'}）`);
  }

  if (missingKeys.length > 0 || unsatisfiedGroups.length > 0) {
    console.error(`[render:check] FAIL：缺失 ${missingKeys.length} 个必需变量，${unsatisfiedGroups.length} 个二选一组未满足`);
    process.exit(1);
  }
  console.log('[render:check] PASS：根 render.yaml 覆盖全部启动必需环境变量');
}

const isMainModule = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMainModule) {
  main().catch((error) => {
    console.error(`[render:check] 未预期错误: ${error instanceof Error ? error.stack : String(error)}`);
    process.exit(1);
  });
}