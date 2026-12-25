import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class CozeClientService {
  private readonly logger = new Logger(CozeClientService.name);
  private readonly accessToken: string;
  private readonly baseUrl: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
  ) {
    this.accessToken = this.configService.get<string>('COZE_ACCESS_TOKEN', '');
    this.baseUrl = this.configService.get<string>('COZE_BASE_URL', 'https://api.coze.cn/v1');
  }

  async runWorkflow(
    workflowId: string,
    parameters: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    try {
      // 修复 URL bug：Coze 官方文档为 /workflow/run（单数）
      // 信息来源：https://www.coze.cn/open/docs/developer_guides/workflow_run
      const response = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/workflow/run`,
          {
            workflow_id: workflowId,
            parameters,
          },
          {
            headers: {
              Authorization: `Bearer ${this.accessToken}`,
              'Content-Type': 'application/json',
            },
          },
        ),
      );
      return response.data?.data || response.data;
    } catch (error) {
      this.logger.error(`Coze工作流执行失败: ${(error as Error).message}`);
      throw error;
    }
  }

  async streamRunWorkflow(
    workflowId: string,
    parameters: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    try {
      // 修复 URL bug：Coze 官方文档为 /workflow/stream_run（单数）
      // 信息来源：https://docs.coze.cn/developer_guides/workflow_stream_run
      const response = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/workflow/stream_run`,
          {
            workflow_id: workflowId,
            parameters,
          },
          {
            headers: {
              Authorization: `Bearer ${this.accessToken}`,
              'Content-Type': 'application/json',
            },
            responseType: 'stream',
          },
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error(`Coze流式工作流执行失败: ${(error as Error).message}`);
      throw error;
    }
  }
}
