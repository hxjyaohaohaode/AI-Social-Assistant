import {
    Injectable,
    Logger,
    BadRequestException,
    UnauthorizedException,
    ServiceUnavailableException,
    InternalServerErrorException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { AxiosError } from 'axios';
import { CozeSearchConfigService } from './coze-search-config.service';

/**
 * Coze 工作流执行子服务（含重试）
 *
 * 职责：
 *   - 调用 Coze /workflow/run API 执行工作流
 *   - 实现指数退避重试（最多 3 次，间隔 1s → 2s → 4s）
 *   - 实现错误分类处理：
 *       - 401/403 鉴权失败，不重试
 *       - 429 限流，重试
 *       - 5xx 服务端错误，重试
 *       - 4xx（非 401/403/429）请求错误，不重试
 *
 * 设计意图：从 CozeSearchService 中拆分"HTTP 调用 + 重试控制"逻辑，
 *           token 与 baseUrl 由 CozeSearchConfigService 统一提供。
 *
 * 信息来源：Coze 官方文档 https://docs.coze.cn/developer_guides/workflow_run
 *           - POST https://api.coze.cn/v1/workflow/run
 *           - 请求体: { workflow_id, parameters, is_async: false }
 *           - 响应: { code: 0, data: "...", debug_url, msg, cost, token }
 *           - data 字段为 JSON 字符串，需二次解析
 */
@Injectable()
export class CozeSearchExecutorService {
    private readonly logger = new Logger(CozeSearchExecutorService.name);

    /** 最大重试次数（含首次调用） */
    private static readonly MAX_ATTEMPTS = 3;
    /** 初始退避基数（毫秒），实际退避 = BASE * 2^(attempt-1) */
    private static readonly BACKOFF_BASE_MS = 1000;
    /** Coze API 调用超时（毫秒） */
    private static readonly REQUEST_TIMEOUT_MS = 30000;

    constructor(
        private readonly httpService: HttpService,
        private readonly configService: CozeSearchConfigService,
    ) { }

    /**
     * 执行 Coze 工作流（含重试）
     */
    async executeWorkflowWithRetry(
        workflowId: string,
        parameters: Record<string, unknown>,
    ): Promise<{
        code: number;
        data: unknown;
        debugUrl?: string;
        msg?: string;
        cost?: string;
        token?: number;
    }> {
        const token = await this.configService.resolveApiToken();
        if (!token) {
            throw new UnauthorizedException('未配置 Coze API Token');
        }
        const baseUrl = this.configService.getBaseUrl();

        let lastError: Error = new Error('Coze 调用失败：未知错误');
        for (let attempt = 1; attempt <= CozeSearchExecutorService.MAX_ATTEMPTS; attempt++) {
            try {
                const response = await firstValueFrom(
                    this.httpService.post(
                        `${baseUrl}/workflow/run`,
                        {
                            workflow_id: workflowId,
                            parameters,
                            is_async: false,
                        },
                        {
                            headers: {
                                Authorization: `Bearer ${token}`,
                                'Content-Type': 'application/json',
                            },
                            timeout: CozeSearchExecutorService.REQUEST_TIMEOUT_MS,
                        },
                    ),
                );

                // Coze 响应体结构：{ code, data, debug_url, msg, cost, token }
                // code === 0 表示成功，其他值表示业务失败
                const body = response.data as {
                    code?: number;
                    data?: unknown;
                    debug_url?: string;
                    msg?: string;
                    cost?: string;
                    token?: number;
                };
                if (!body || body.code !== 0) {
                    const msg = body?.msg || '未知错误';
                    // 业务错误不重试
                    throw new BadRequestException(`Coze 工作流执行失败: ${msg}`);
                }

                return {
                    code: body.code,
                    data: body.data,
                    debugUrl: body.debug_url,
                    msg: body.msg,
                    cost: body.cost,
                    token: body.token,
                };
            } catch (error) {
                lastError = error as Error;
                const axiosErr = error as AxiosError;
                const status = axiosErr.response?.status;

                // 不可重试的错误：鉴权失败、客户端请求错误
                if (status === 401 || status === 403) {
                    throw new UnauthorizedException(
                        `Coze 鉴权失败 (HTTP ${status})，请检查 API Token`,
                    );
                }
                if (status && status >= 400 && status < 500 && status !== 429) {
                    // BadRequestException 来自工作流业务错误，直接抛出
                    if (error instanceof BadRequestException) throw error;
                    const errData = axiosErr.response?.data as { msg?: string } | undefined;
                    throw new BadRequestException(
                        `Coze 请求错误 (HTTP ${status}): ${errData?.msg || axiosErr.message}`,
                    );
                }

                // 可重试的错误：429 / 5xx / 网络错误
                if (attempt < CozeSearchExecutorService.MAX_ATTEMPTS) {
                    const backoff =
                        CozeSearchExecutorService.BACKOFF_BASE_MS * Math.pow(2, attempt - 1);
                    this.logger.warn(
                        `Coze 调用失败 (attempt ${attempt}/${CozeSearchExecutorService.MAX_ATTEMPTS}), ` +
                        `HTTP ${status ?? 'N/A'}, ${backoff}ms 后重试: ${axiosErr.message}`,
                    );
                    await this.sleep(backoff);
                }
            }
        }

        // 重试耗尽，根据错误类型抛出对应异常
        const axiosErr = lastError as AxiosError;
        const status = axiosErr.response?.status;
        if (status === 429) {
            throw new ServiceUnavailableException(
                'Coze API 限流，请稍后重试（已重试 3 次）',
            );
        }
        if (status && status >= 500) {
            throw new ServiceUnavailableException(
                `Coze 服务端异常 (HTTP ${status})，请稍后重试`,
            );
        }
        throw new InternalServerErrorException(
            `Coze 调用失败（已重试 ${CozeSearchExecutorService.MAX_ATTEMPTS} 次）: ${lastError.message}`,
        );
    }

    private sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
}
