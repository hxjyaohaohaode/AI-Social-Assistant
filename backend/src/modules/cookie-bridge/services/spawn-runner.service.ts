import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { spawn, ChildProcess } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';

/**
 * Python 子进程执行结果。
 */
interface SpawnResult {
  success: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  parsedData?: unknown;
  error?: string;
}

/**
 * Spawn 子进程执行器（备用通道）。
 *
 * 设计意图：
 *   - 作为 HTTP API 通道的备用方案，在 HTTP 不可用或长任务场景使用
 *   - 直接 spawn Python CLI 进程，通过 stdout/stderr 收集结果
 *   - 支持 mTLS 内部 token 通过环境变量传递
 *   - 进程超时自动 kill（防止僵尸进程占用 Render 资源）
 *
 * 使用场景：
 *   - HTTP 熔断中（自动降级到 spawn）
 *   - 批量 Cookie 重新登录（长任务，spawn 比 HTTP 更稳定）
 *   - 全量数据校准（一次性大批量任务）
 *
 * 约定：
 *   - Python CLI 脚本输出格式：最后一行为 JSON 结果（其他行视为日志）
 *   - 退出码 0 = 成功，非 0 = 失败
 *
 * 信息时效: 截至 2026-07-27
 */
@Injectable()
export class SpawnRunnerService {
  private readonly logger = new Logger(SpawnRunnerService.name);
  private readonly pythonPath: string;
  private readonly cliBasePath: string;
  private readonly internalToken?: string;
  private readonly runningProcesses = new Map<string, ChildProcess>();

  constructor(private readonly configService: ConfigService) {
    this.pythonPath = this.configService.get<string>('COOKIE_AUTO_PYTHON_PATH', 'python');
    // CLI 脚本目录：backend/python-services/cookie-auto/cli/
    const cliDefaultPath = path.resolve(process.cwd(), '..', 'python-services', 'cookie-auto', 'cli');
    this.cliBasePath = this.configService.get<string>('COOKIE_AUTO_CLI_PATH', cliDefaultPath);
    this.internalToken = this.configService.get<string>('COOKIE_AUTO_INTERNAL_TOKEN');

    if (!fs.existsSync(this.cliBasePath)) {
      this.logger.warn(`CLI 目录不存在: ${this.cliBasePath}（spawn 通道将不可用）`);
    }
  }

  /**
   * 执行 Python CLI 脚本。
   *
   * @param scriptName 脚本名（不含 .py，如 'publish'）
   * @param args 命令行参数数组
   * @param options 选项
   */
  async run(
    scriptName: string,
    args: string[],
    options: { timeoutMs?: number; taskId?: string } = {},
  ): Promise<SpawnResult> {
    const { timeoutMs = 180000, taskId } = options;
    const scriptPath = path.join(this.cliBasePath, `${scriptName}.py`);

    if (!fs.existsSync(scriptPath)) {
      return {
        success: false,
        exitCode: null,
        stdout: '',
        stderr: `脚本不存在: ${scriptPath}`,
        durationMs: 0,
        error: `脚本不存在: ${scriptName}.py`,
      };
    }

    const startTime = Date.now();
    const fullArgs = [scriptPath, ...args];

    // 通过环境变量传递敏感信息（不暴露在命令行）
    const env: NodeJS.ProcessEnv = { ...process.env };
    if (this.internalToken) {
      env.COOKIE_AUTO_INTERNAL_TOKEN = this.internalToken;
    }

    return new Promise<SpawnResult>((resolve) => {
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let resolved = false;

      const proc = spawn(this.pythonPath, fullArgs, {
        env,
        cwd: this.cliBasePath,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      if (taskId) {
        this.runningProcesses.set(taskId, proc);
      }

      const timer = setTimeout(() => {
        timedOut = true;
        try {
          proc.kill('SIGTERM');
          // 5s 后强制 kill
          setTimeout(() => {
            if (!proc.killed) {
              proc.kill('SIGKILL');
            }
          }, 5000);
        } catch (err) {
          this.logger.error(`kill 进程失败: ${(err as Error).message}`);
        }
      }, timeoutMs);

      proc.stdout?.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
        // 防止 stdout 无限增长（最多 1MB）
        if (stdout.length > 1024 * 1024) {
          stdout = stdout.slice(-512 * 1024);
        }
      });

      proc.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
        if (stderr.length > 512 * 1024) {
          stderr = stderr.slice(-256 * 1024);
        }
      });

      proc.on('error', (err: Error) => {
        if (resolved) return;
        resolved = true;
        clearTimeout(timer);
        if (taskId) this.runningProcesses.delete(taskId);

        this.logger.error(`spawn 进程错误: ${err.message}`);
        resolve({
          success: false,
          exitCode: null,
          stdout,
          stderr: stderr + err.message,
          durationMs: Date.now() - startTime,
          error: `进程启动失败: ${err.message}`,
        });
      });

      proc.on('close', (code: number | null) => {
        if (resolved) return;
        resolved = true;
        clearTimeout(timer);
        if (taskId) this.runningProcesses.delete(taskId);

        const durationMs = Date.now() - startTime;

        if (timedOut) {
          resolve({
            success: false,
            exitCode: code,
            stdout,
            stderr,
            durationMs,
            error: `执行超时（${timeoutMs}ms）`,
          });
          return;
        }

        // 解析最后一行 JSON
        let parsedData: unknown = undefined;
        const lines = stdout.trim().split('\n').filter(Boolean);
        const lastLine = lines[lines.length - 1] ?? '';
        if (lastLine.startsWith('{') || lastLine.startsWith('[')) {
          try {
            parsedData = JSON.parse(lastLine);
          } catch {
            // 最后一行不是合法 JSON，忽略
          }
        }

        resolve({
          success: code === 0,
          exitCode: code,
          stdout,
          stderr,
          durationMs,
          parsedData,
          error: code !== 0 ? `退出码 ${code}: ${stderr.slice(-500)}` : undefined,
        });
      });
    });
  }

  /**
   * 主动终止正在运行的进程。
   */
  killTask(taskId: string): boolean {
    const proc = this.runningProcesses.get(taskId);
    if (!proc) return false;
    try {
      proc.kill('SIGTERM');
      this.runningProcesses.delete(taskId);
      this.logger.warn(`已终止任务进程: ${taskId}`);
      return true;
    } catch (err) {
      this.logger.error(`终止进程失败: ${(err as Error).message}`);
      return false;
    }
  }

  /**
   * 获取正在运行的进程数（用于监控）。
   */
  getRunningCount(): number {
    return this.runningProcesses.size;
  }

  /**
   * 发布任务（spawn 通道）。
   */
  async runPublish(params: {
    platform: string;
    account: string;
    file: string;
    title: string;
    tags?: string[];
    scheduledAt?: string;
    groupId?: string;
    taskId?: string;
  }): Promise<SpawnResult> {
    const args = [
      '--platform', params.platform,
      '--account', params.account,
      '--file', params.file,
      '--title', params.title,
    ];
    if (params.tags?.length) args.push('--tags', params.tags.join(','));
    if (params.scheduledAt) args.push('--scheduled-at', params.scheduledAt);
    if (params.groupId) args.push('--group-id', params.groupId);

    return this.run('publish', args, { taskId: params.taskId, timeoutMs: 180000 });
  }

  /**
   * Cookie 检测（spawn 通道）。
   */
  async runCookieCheck(params: {
    platform: string;
    account: string;
    force?: boolean;
    taskId?: string;
  }): Promise<SpawnResult> {
    const args = ['--platform', params.platform, '--account', params.account];
    if (params.force) args.push('--force');
    return this.run('cookie_check', args, { taskId: params.taskId, timeoutMs: 30000 });
  }

  /**
   * Cookie 扫码登录（spawn 通道）。
   */
  async runCookieLogin(params: {
    platform: string;
    account: string;
    taskId?: string;
  }): Promise<SpawnResult> {
    const args = ['--platform', params.platform, '--account', params.account];
    return this.run('cookie_login', args, { taskId: params.taskId, timeoutMs: 300000 });
  }
}
