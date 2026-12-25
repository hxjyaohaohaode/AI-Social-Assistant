#!/usr/bin/env node
/**
 * N-01 回归断言：关键配置文件不得含 UTF-8 BOM（EF BB BF）。
 *
 * 背景（2026-08-10 审计 N-01）：
 *   backend/.env 头部曾有 17 个连续 BOM 导致 docker compose 解析失败；
 *   frontend/.umirc.ts 头部曾有 3 个 BOM。
 *
 * 规则：对下列文件逐一读首 3 字节，若为 EF BB BF 即失败并列出。
 *   不存在的文件跳过（如 CI 环境中 backend/.env 通常不入库），不算失败。
 *
 * 退出码：0 全部通过 / 1 存在 BOM
 */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '..');

const TARGETS = [
  'backend/.env',
  'backend/.env.example',
  'backend/.env.production.example',
  'frontend/.env',
  'frontend/.env.example',
  'frontend/.umirc.ts',
  'render.yaml',
  'docker-compose.yml',
  '.env.example',
  '.github/workflows/ci.yml',
];

async function main() {
  const bomFiles = [];
  const missingFiles = [];
  const okFiles = [];

  for (const rel of TARGETS) {
    const abs = join(projectRoot, rel);
    let head;
    try {
      const buf = await readFile(abs);
      head = buf.subarray(0, 3);
    } catch {
      missingFiles.push(rel);
      continue;
    }
    if (head.length === 3 && head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) {
      bomFiles.push(rel);
    } else {
      okFiles.push(rel);
    }
  }

  console.log(`[check-bom] 无 BOM 通过 ${okFiles.length} 个:`);
  for (const f of okFiles) console.log(`  - ${f}`);
  if (missingFiles.length > 0) {
    console.log(`[check-bom] 跳过不存在文件 ${missingFiles.length} 个（不算失败）:`);
    for (const f of missingFiles) console.log(`  - ${f}`);
  }
  if (bomFiles.length > 0) {
    console.error(`[check-bom] FAIL: 以下 ${bomFiles.length} 个文件头部含 UTF-8 BOM（EF BB BF）:`);
    for (const f of bomFiles) console.error(`  - ${f}`);
    console.error('[check-bom] 请以无 BOM UTF-8 重写该文件（PowerShell: [System.IO.File]::WriteAllText($p, $text, [System.Text.UTF8Encoding]::new($false))）');
    process.exit(1);
  }
  console.log('[check-bom] 结论: PASS');
  process.exit(0);
}

main().catch((err) => {
  console.error(`[check-bom] 未预期错误: ${err.stack || err.message}`);
  process.exit(1);
});
