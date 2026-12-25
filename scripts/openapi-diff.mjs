#!/usr/bin/env node
/**
 * OpenAPI 契约 diff 检查脚本（Task 6.2 / M-01 升级）
 *
 * 设计意图：
 *   比较基线 OpenAPI 文档（scripts/openapi-baseline.json）与新导出
 *   （backend/dist/openapi.json，由 backend npm run openapi:export 生成），
 *   检测破坏性变更并阻断 CI；非破坏性新增仅记录。
 *
 * 检测规则：
 *   破坏性（BREAKING）：
 *     1. 删除路径（基线有、新版无）
 *     2. 路径上删除 HTTP 方法
 *     3. 参数变必填（optional -> required）
 *     4. 删除参数（服务端 forbidNonWhitelisted=true，客户端再传即 400，视为破坏）
 *     5. 已有响应码的 schema 结构变更（递归对比，忽略 description 等说明文本）
 *   非破坏（ADDED）：
 *     - 新增路径 / 新增方法 / 新增可选参数 / 新增响应码
 *
 * 退出码：
 *   0 = 通过（含首次基线建立、仅非破坏新增、或 OPENAPI_ALLOW_BREAKING=1 显式放行）
 *   1 = 存在破坏性变更且未显式放行，或输入缺失
 *
 * 环境变量：
 *   OPENAPI_ALLOW_BREAKING=1  破坏性变更仅告警（显式确认语义），不自动改基线
 *   OPENAPI_UPDATE_BASELINE=1 将当前导出刷新为新基线（退出 0）
 *
 * 信息时效：截至 2026-08-14
 */
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
// 支持环境变量覆盖路径（便于 CI 与本地验证使用临时文件）
const BASELINE_PATH = process.env.OPENAPI_BASELINE ?? join(HERE, 'openapi-baseline.json');
const CURRENT_PATH =
  process.env.OPENAPI_CURRENT ?? join(ROOT, 'backend', 'dist', 'openapi.json');

const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

/** 变更条目：kind=breaking | added */
const breaking = [];
const added = [];

function fail(message) {
  console.error(`[openapi:diff] 错误: ${message}`);
  process.exit(1);
}

/** 递归排序 key 的稳定 JSON 序列化，用于 schema 结构对比（忽略键序差异） */
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

/** 提取某响应对象的"结构指纹"：状态码 -> 各 content-type 的 schema 稳定序列化 */
function responseFingerprint(responses) {
  if (!responses || typeof responses !== 'object') return {};
  const out = {};
  for (const [code, resp] of Object.entries(responses)) {
    const content = resp && typeof resp === 'object' ? resp.content : undefined;
    if (!content || typeof content !== 'object') {
      out[code] = '(no-content)';
      continue;
    }
    for (const [media, mediaObj] of Object.entries(content)) {
      out[`${code}|${media}`] = stableStringify(mediaObj && mediaObj.schema);
    }
  }
  return out;
}

/** 对比单个 operation（方法级）：参数必填转变、参数删除、响应 schema 变更、新增项 */
function diffOperation(method, path, baseOp, curOp) {
  const baseParams = Array.isArray(baseOp.parameters) ? baseOp.parameters : [];
  const curParams = Array.isArray(curOp.parameters) ? curOp.parameters : [];
  const baseMap = new Map(baseParams.map((p) => [`${p.in}:${p.name}`, p]));
  const curMap = new Map(curParams.map((p) => [`${p.in}:${p.name}`, p]));

  for (const [key, baseP] of baseMap) {
    const curP = curMap.get(key);
    if (!curP) {
      breaking.push(`参数删除: ${method.toUpperCase()} ${path} ${key}`);
      continue;
    }
    if (!baseP.required && curP.required) {
      breaking.push(`参数变必填: ${method.toUpperCase()} ${path} ${key} (optional -> required)`);
    }
  }
  for (const key of curMap.keys()) {
    if (!baseMap.has(key)) {
      const curP = curMap.get(key);
      const suffix = curP.required ? ' (required!)' : '';
      if (curP.required) {
        breaking.push(`新增必填参数: ${method.toUpperCase()} ${path} ${key} (新增即 required，对旧客户端为破坏)`);
      } else {
        added.push(`新增可选参数: ${method.toUpperCase()} ${path} ${key}${suffix}`);
      }
    }
  }

  const baseResp = responseFingerprint(baseOp.responses);
  const curResp = responseFingerprint(curOp.responses);
  for (const [key, fp] of Object.entries(baseResp)) {
    const newFp = curResp[key];
    if (newFp === undefined) {
      breaking.push(`响应删除: ${method.toUpperCase()} ${path} ${key}`);
    } else if (newFp !== fp) {
      breaking.push(`响应 schema 变更: ${method.toUpperCase()} ${path} ${key}`);
    }
  }
  for (const key of Object.keys(curResp)) {
    if (!(key in baseResp)) added.push(`新增响应: ${method.toUpperCase()} ${path} ${key}`);
  }
}
/** 主流程：路径级与方法级 diff */
function diffDocuments(baseline, current) {
  const basePaths = baseline.paths ?? {};
  const curPaths = current.paths ?? {};

  for (const path of Object.keys(basePaths)) {
    if (!curPaths[path]) {
      breaking.push(`路径删除: ${path}`);
      continue;
    }
    for (const method of HTTP_METHODS) {
      const baseOp = basePaths[path][method];
      if (!baseOp) continue;
      const curOp = curPaths[path][method];
      if (!curOp) {
        breaking.push(`方法删除: ${method.toUpperCase()} ${path}`);
        continue;
      }
      diffOperation(method, path, baseOp, curOp);
    }
  }

  for (const path of Object.keys(curPaths)) {
    if (!basePaths[path]) {
      const methods = HTTP_METHODS.filter((m) => curPaths[path][m]);
      added.push(`新增路径: ${path} [${methods.join(',').toUpperCase()}]`);
      continue;
    }
    for (const method of HTTP_METHODS) {
      if (curPaths[path][method] && !basePaths[path][method]) {
        added.push(`新增方法: ${method.toUpperCase()} ${path}`);
      }
    }
  }
}

function printReport() {
  console.log('=== OpenAPI 契约 diff 报告 ===');
  console.log(`基线: ${BASELINE_PATH}`);
  console.log(`当前: ${CURRENT_PATH}`);
  console.log(`\n[破坏性变更] ${breaking.length} 项`);
  for (const item of breaking) console.log(`  ✗ ${item}`);
  console.log(`\n[非破坏性新增] ${added.length} 项`);
  for (const item of added) console.log(`  + ${item}`);
}

function main() {
  if (!existsSync(CURRENT_PATH)) {
    fail(`未找到 ${CURRENT_PATH}，请先在 backend 目录运行 npm run openapi:export`);
  }
  const current = JSON.parse(readFileSync(CURRENT_PATH, 'utf8'));

  if (!existsSync(BASELINE_PATH)) {
    copyFileSync(CURRENT_PATH, BASELINE_PATH);
    const pathCount = Object.keys(current.paths ?? {}).length;
    console.log(`基线建立: ${BASELINE_PATH}`);
    console.log(`已将当前导出（${pathCount} paths）保存为基线，本次不做 diff。`);
    console.log('后续运行将与之比对，破坏性变更将导致退出码 1。');
    process.exit(0);
  }

  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
  diffDocuments(baseline, current);
  printReport();

  if (process.env.OPENAPI_UPDATE_BASELINE === '1') {
    copyFileSync(CURRENT_PATH, BASELINE_PATH);
    console.log('\nOPENAPI_UPDATE_BASELINE=1：基线已刷新为当前导出。');
    process.exit(0);
  }

  if (breaking.length > 0) {
    if (process.env.OPENAPI_ALLOW_BREAKING === '1') {
      console.warn(
        `\n[WARN] OPENAPI_ALLOW_BREAKING=1：${breaking.length} 项破坏性变更已显式放行（仅告警）。` +
          ' 基线未更新；如确认接受，请使用 OPENAPI_UPDATE_BASELINE=1 刷新基线。',
      );
      process.exit(0);
    }
    console.error(
      `\n[FAIL] 检测到 ${breaking.length} 项破坏性变更。` +
        ' 若为有意变更，请以 OPENAPI_ALLOW_BREAKING=1 显式确认并随后刷新基线。',
    );
    process.exit(1);
  }

  console.log('\n契约检查通过：无破坏性变更。');
  process.exit(0);
}

main();