import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';


/**
 * 小红书 MCP JSON-RPC 客户端。
 *
 * @deprecated（2026-08-25 审计）：当前全仓无调用方——xiaohongshu.publisher 与
 * feedback-loop 均直接使用 HTTP /tools/call 而非本 JSON-RPC 封装。
 * 保留以备 MCP JSON-RPC 面接入，使用前先补调用方。
 */
@Injectable()
export class XhsMcpClientService {
  private readonly logger = new Logger(XhsMcpClientService.name);
  private readonly mcpServerUrl: string;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {
    // 2026-08-22 统一：变量名收敛为 XHS_MCP_URL（与 xiaohongshu.publisher /
    // feedback-loop / render.yaml 一致），XHS_MCP_SERVER_URL 保留为兼容回退；
    // 端口事实源为 18060（此前默认 :3000 导致调用必失败）
    this.mcpServerUrl =
      this.configService.get<string>('XHS_MCP_URL')?.trim() ||
      this.configService.get<string>('XHS_MCP_SERVER_URL')?.trim() ||
      'http://xhs-mcp:18060';
  }

  async callMethod(
    method: string,
    params: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    try {
      const response = await firstValueFrom(
        this.httpService.post(`${this.mcpServerUrl}/jsonrpc`, {
          jsonrpc: '2.0',
          method,
          params,
          id: Date.now(),
        }),
      );
      return response.data?.result || {};
    } catch (error) {
      this.logger.error(`XHS MCP调用失败: ${(error as Error).message}`);
      throw error;
    }
  }

  async publishNote(params: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.callMethod('publish_note', params);
  }

  async getNoteDetail(noteId: string): Promise<Record<string, unknown>> {
    return this.callMethod('get_note_detail', { note_id: noteId });
  }

  async searchNotes(keyword: string, limit = 20): Promise<Record<string, unknown>> {
    return this.callMethod('search_notes', { keyword, limit });
  }
}
