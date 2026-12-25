#!/usr/bin/env node
/**
 * B-01 回归断言：生产构建产物中 API baseURL 不得被双重序列化。
 *
 * 背景（2026-08-10 审计 Blocker B-01）：
 *   .umirc.ts 曾对已是 string 的 apiBaseUrl 手动 JSON.stringify，而 Umi 4 的
 *   define 会对配置值再执行一次 JSON.stringify（证据：
 *   node_modules/@umijs/bundler-webpack/dist/config/definePlugin.js resolveDefine()：
 *   `define[key] = JSON.stringify(userConfig.define[key])`），导致产物中
 *   baseURL 运行时值为 '"/api"'（值内含引号），登录等全部接口走错路径。
 *
 * 判定规则：
 *   1. 错误形态（双重包裹）：字符串字面量的值本身又是带引号的 "/api"，
 *      如 '"/api"' 或 "\"/api\"" —— 正则匹配 [定界引号][可选转义引号]/api[可选转义引号][同侧定界引号]
 *   2. 错误形态（baseURL 值首尾为引号字符）：baseURL:"..." 解出的值以 " 或 ' 开头且结尾
 *   3. 前置条件：dist/*.js 中必须至少存在一处 baseURL 字符串赋值（防止断言空转）
 *
 * 退出码：0 通过 / 1 失败（发现双重序列化或找不到 baseURL 赋值）
 */
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distDir = join(__dirname, '..', 'dist');

// 双重包裹形态一：外层单引号 + 内层裸双引号，如 '"/api"'
// 双重包裹形态二：外层双引号 + 内层转义双引号，如 "\"/api\""
const DOUBLE_WRAPPED_API = /(["'])\s*(?:\\?["'])\s*\/api\s*(?:\\?["'])\s*\1/g;

// baseURL 直接字符串字面量形态（压缩产物中对象 key 不会被混淆）
const BASEURL_LITERAL = /baseURL\s*:\s*("[^"\n]*"|'[^'\n]*')/g;

// baseURL 变量引用形态（esbuild 常保留 const/let/var 或逗号序列赋值后引用），
// 如 `var s="/api"; axios.create({baseURL:s})` —— 需回溯变量的字符串赋值
const BASEURL_VARREF = /baseURL\s*:\s*([A-Za-z_$][\w$]*)/g;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findVarAssignments(content, varName) {
  const re = new RegExp(
    `(?:var |let |const |[,;{(])\\s*${escapeRegExp(varName)}\\s*=\\s*("[^"\\n]*"|'[^'\\n]*')`,
    'g',
  );
  const literals = [];
  let m;
  while ((m = re.exec(content)) !== null) {
    literals.push(m[1]);
  }
  return literals;
}

function unquote(literal) {
  const quote = literal[0];
  const inner = literal.slice(1, -1);
  if (quote === '"') {
    return inner.replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
  }
  return inner.replace(/\\'/g, "'");
}

async function main() {
  let files;
  try {
    files = (await readdir(distDir)).filter((f) => f.endsWith('.js'));
  } catch (err) {
    console.error(`[assert-baseurl] 无法读取 dist 目录（先执行 npm run build）: ${distDir}`);
    console.error(`[assert-baseurl] ${err.message}`);
    process.exit(1);
  }
  if (files.length === 0) {
    console.error('[assert-baseurl] dist 下无 .js 产物，请先执行生产构建');
    process.exit(1);
  }

  const doubleWrappedHits = [];
  const baseURLAssignments = [];

  for (const file of files) {
    const content = await readFile(join(distDir, file), 'utf8');
    let m;
    DOUBLE_WRAPPED_API.lastIndex = 0;
    while ((m = DOUBLE_WRAPPED_API.exec(content)) !== null) {
      const start = Math.max(0, m.index - 40);
      doubleWrappedHits.push({ file, match: m[0], context: content.slice(start, m.index + m[0].length + 40) });
    }
    BASEURL_LITERAL.lastIndex = 0;
    while ((m = BASEURL_LITERAL.exec(content)) !== null) {
      baseURLAssignments.push({ file, literal: m[1], value: unquote(m[1]) });
    }
    // 变量引用形态：baseURL:s → 回溯 s="/api" 赋值字面量
    BASEURL_VARREF.lastIndex = 0;
    while ((m = BASEURL_VARREF.exec(content)) !== null) {
      for (const literal of findVarAssignments(content, m[1])) {
        baseURLAssignments.push({ file, literal, value: unquote(literal), viaVar: m[1] });
      }
    }
  }

  // 规则 2：baseURL 赋值中，值首尾均为引号字符 => 双重序列化
  const badBaseURLValues = baseURLAssignments.filter(
    (a) => /^["']/.test(a.value) && /["']$/.test(a.value) && a.value.length >= 2,
  );

  let failed = false;

  if (doubleWrappedHits.length > 0) {
    failed = true;
    console.error(`[assert-baseurl] FAIL: 产物中发现双重包裹的 "/api" 形态 ${doubleWrappedHits.length} 处（B-01 复现）:`);
    for (const hit of doubleWrappedHits.slice(0, 5)) {
      console.error(`  - ${hit.file} :: ${JSON.stringify(hit.match)}`);
      console.error(`    context: ...${hit.context}...`);
    }
  }

  if (badBaseURLValues.length > 0) {
    failed = true;
    console.error(`[assert-baseurl] FAIL: baseURL 值首尾含引号字符（双重序列化）${badBaseURLValues.length} 处:`);
    for (const hit of badBaseURLValues.slice(0, 5)) {
      console.error(`  - ${hit.file} :: literal=${hit.literal} => value=${JSON.stringify(hit.value)}`);
    }
  }

  if (baseURLAssignments.length === 0) {
    failed = true;
    console.error('[assert-baseurl] FAIL: dist/*.js 中未找到任何 baseURL 字符串赋值（断言空转，构建产物异常）');
  } else {
    const good = baseURLAssignments.filter((a) => !badBaseURLValues.includes(a));
    if (good.length > 0) {
      console.log(`[assert-baseurl] OK: 找到 ${good.length} 处正常 baseURL 赋值（值无引号包裹），样例:`);
      for (const a of good.slice(0, 3)) {
        const via = a.viaVar ? `（产物形态 baseURL:${a.viaVar}，回溯赋值 ${a.viaVar}=${a.literal}）` : '';
        console.log(`  - ${a.file} :: baseURL:${a.literal}${via}`);
      }
    }
  }

  if (failed) {
    console.error('[assert-baseurl] 结论: FAIL（存在双重序列化或断言空转）');
    process.exit(1);
  }
  console.log(`[assert-baseurl] 结论: PASS（扫描 ${files.length} 个 JS 产物，双重包裹形态 0 处）`);
  process.exit(0);
}

main().catch((err) => {
  console.error(`[assert-baseurl] 未预期错误: ${err.stack || err.message}`);
  process.exit(1);
});
