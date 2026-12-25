import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { ConfigService } from '@nestjs/config';
import { PlatformPublisher } from './platform-publisher.interface';

interface XhsMcpConfig {
  baseUrl: string;
  cookieEncryptKey: string;
  proxyServer?: string;
}

/** XHS MCP 工具名称常量 */
const XHS_TOOLS = {
  PUBLISH_NOTE: 'publish_note',
  UPLOAD_MEDIA: 'upload_media',
  CHECK_LOGIN: 'check_login',
  GET_NOTES: 'get_notes',
};

/** 小红书笔记内容约束 */
const XHS_LIMITS = {
  TITLE_MAX_LENGTH: 20,
  BODY_MAX_LENGTH: 1000,
  TAG_MAX_COUNT: 10,
  IMAGE_MAX_COUNT: 18,
};

interface PublishNoteParams {
  [key: string]: unknown;
  title: string;
  content: string;
  images?: string[];
  video?: string;
  tags?: string[];
  location?: string;
  is_public?: boolean;
}

interface McpCallResponse {
  content?: Array<{ type: string; text: string }>;
  isError?: boolean;
}

@Injectable()
export class XiaohongshuPublisher implements PlatformPublisher {
  readonly platform = 'xiaohongshu' as const;
  private readonly logger = new Logger(XiaohongshuPublisher.name);
  private readonly mcpBaseUrl: string;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {
    this.mcpBaseUrl = this.configService.get<string>('XHS_MCP_URL', 'http://xhs-mcp:18060');
  }

  // ==================== 核心发布接口 ====================

  async publish(
    content: Record<string, unknown>,
    account: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const title = (content.title as string) || '';
    const body = (content.body as string) || '';
    const tags = (content.tags as string[]) || (content.hashtags as string[]) || [];
    const images = (content.images as string[]) || [];
    const videoUrl = content.videoUrl as string | undefined;
    const coverUrl = content.coverUrl as string | undefined;

    // 1. 内容校验
    const validation = await this.validateContent({ title, body, images, tags, videoUrl, coverUrl });
    if (!validation.valid) {
      return {
        success: false,
        platform: 'xiaohongshu',
        status: 'validation_failed',
        errors: validation.errors,
        message: `内容校验失败: ${validation.errors.join('; ')}`,
      };
    }

    // 2. 检查 XHS MCP 服务可用性
    const mcpAvailable = await this.checkMcpAvailability();
    if (!mcpAvailable) {
      return this.fallbackToRpa(title, body, tags, images, videoUrl, coverUrl, account);
    }

    // 3. 通过 MCP 发布笔记
    try {
      const noteParams: PublishNoteParams = {
        title: title.substring(0, XHS_LIMITS.TITLE_MAX_LENGTH),
        content: body.substring(0, XHS_LIMITS.BODY_MAX_LENGTH),
        tags: tags.slice(0, XHS_LIMITS.TAG_MAX_COUNT),
        is_public: true,
      };

      // 处理媒体素材
      if (videoUrl) {
        noteParams.video = videoUrl;
        // 如果有封面图，先上传
        if (coverUrl) {
          noteParams.images = [coverUrl];
        }
      } else if (images.length > 0) {
        noteParams.images = images.slice(0, XHS_LIMITS.IMAGE_MAX_COUNT);
      } else if (coverUrl) {
        noteParams.images = [coverUrl];
      }

      // 上传媒体到小红书
      if (noteParams.images?.length) {
        noteParams.images = await this.uploadMediaBatch(noteParams.images);
      }
      if (noteParams.video && !noteParams.video.startsWith('http')) {
        const [uploadedVideo] = await this.uploadMediaBatch([noteParams.video]);
        noteParams.video = uploadedVideo;
      }

      // 调用 MCP 发布工具
      const publishResult = await this.callMcpTool(XHS_TOOLS.PUBLISH_NOTE, noteParams);

      if (publishResult.success) {
        const data = publishResult.data || {};
        this.logger.log(`小红书笔记发布成功: noteId=${data.note_id || 'unknown'}`);
        return {
          success: true,
          platform: 'xiaohongshu',
          postId: data.note_id || `xhs_${Date.now()}`,
          postUrl: data.share_url || data.url || '',
          status: data.status === 'audit' ? 'under_review' : 'published',
          message: data.status === 'audit' ? '笔记已提交审核' : '笔记发布成功',
        };
      }

      throw new Error(publishResult.error || 'MCP 发布返回失败');
    } catch (error) {
      this.logger.error(`XHS MCP 发布失败: ${(error as Error).message}，降级到 RPA 模式`);
      return this.fallbackToRpa(title, body, tags, images, videoUrl, coverUrl, account);
    }
  }

  // ==================== 内容校验 ====================

  async validateContent(content: Record<string, unknown>): Promise<{ valid: boolean; errors: string[] }> {
    const errors: string[] = [];
    const title = (content.title as string) || '';
    const body = (content.body as string) || '';
    const images = (content.images as string[]) || [];
    const videoUrl = content.videoUrl as string | undefined;

    if (!title || title.trim().length === 0) {
      errors.push('小红书标题不能为空');
    } else if (title.length > XHS_LIMITS.TITLE_MAX_LENGTH) {
      errors.push(`小红书标题不能超过${XHS_LIMITS.TITLE_MAX_LENGTH}字（当前${title.length}字）`);
    }

    if (!body || body.trim().length === 0) {
      errors.push('小红书正文不能为空');
    } else if (body.length > XHS_LIMITS.BODY_MAX_LENGTH) {
      errors.push(`小红书正文不能超过${XHS_LIMITS.BODY_MAX_LENGTH}字（当前${body.length}字）`);
    }

    if (images.length === 0 && !videoUrl) {
      errors.push('小红书笔记必须包含至少一张图片或一个视频');
    }

    if (images.length > XHS_LIMITS.IMAGE_MAX_COUNT) {
      errors.push(`小红书图片最多${XHS_LIMITS.IMAGE_MAX_COUNT}张（当前${images.length}张）`);
    }

    return { valid: errors.length === 0, errors };
  }

  // ==================== 预览接口 ====================

  async getPreview(
    content: Record<string, unknown>,
    _account?: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const title = (content.title as string) || '';
    const body = (content.body as string) || '';
    const tags = (content.tags as string[]) || (content.hashtags as string[]) || [];
    const images = (content.images as string[]) || [];
    const videoUrl = content.videoUrl as string | undefined;

    return {
      platform: 'xiaohongshu',
      titlePreview: title.substring(0, XHS_LIMITS.TITLE_MAX_LENGTH),
      bodyPreview: body.substring(0, 100) + (body.length > 100 ? '...' : ''),
      mediaCount: images.length + (videoUrl ? 1 : 0),
      tagsPreview: tags.slice(0, XHS_LIMITS.TAG_MAX_COUNT),
      warnings: [
        ...(title.length > XHS_LIMITS.TITLE_MAX_LENGTH ? [`标题将截断为${XHS_LIMITS.TITLE_MAX_LENGTH}字`] : []),
        ...(body.length > XHS_LIMITS.BODY_MAX_LENGTH ? [`正文将截断为${XHS_LIMITS.BODY_MAX_LENGTH}字`] : []),
        ...(images.length > XHS_LIMITS.IMAGE_MAX_COUNT ? [`图片将截取前${XHS_LIMITS.IMAGE_MAX_COUNT}张`] : []),
        ...(images.length === 0 && !videoUrl ? ['缺少图片或视频素材'] : []),
      ],
      estimatedStatus: 'ready',
    };
  }

  // ==================== MCP 工具调用 ====================

  /** 检查 MCP 服务可用性 */
  private async checkMcpAvailability(): Promise<boolean> {
    try {
      const result = await this.callMcpTool(XHS_TOOLS.CHECK_LOGIN, {});
      return result.success && result.data?.logged_in === true;
    } catch {
      this.logger.warn('XHS MCP 服务不可用或未登录');
      return false;
    }
  }

  /** 调用 MCP 工具 */
  private async callMcpTool(
    toolName: string,
    params: Record<string, unknown>,
  ): Promise<{ success: boolean; data?: Record<string, unknown>; error?: string }> {
    try {
      const response = await firstValueFrom(
        this.httpService.post<McpCallResponse>(
          `${this.mcpBaseUrl}/tools/call`,
          {
            name: toolName,
            arguments: params,
          },
          {
            timeout: 30000,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );

      const data = response.data;
      if (data?.isError) {
        const errorText = data.content?.find((c) => c.type === 'text')?.text || '未知错误';
        return { success: false, error: errorText };
      }

      // 解析返回的文本 JSON
      try {
        const textContent = data.content?.find((c) => c.type === 'text')?.text;
        if (textContent) {
          const parsed = JSON.parse(textContent);
          return { success: true, data: parsed };
        }
      } catch {
        // 可能不是 JSON 格式
      }

      return { success: true, data: { raw: data } };
    } catch (error: unknown) {
      const axiosErr = error as { response?: { status?: number; data?: { message?: string } }; message?: string };
      const status = axiosErr?.response?.status;
      const message = axiosErr?.response?.data?.message || axiosErr?.message || 'MCP 调用失败';

      if (status === 404) {
        this.logger.warn(`XHS MCP 工具 ${toolName} 不存在`);
        return { success: false, error: `工具 ${toolName} 不可用` };
      }

      return { success: false, error: message };
    }
  }

  /** 批量上传媒体到小红书 */
  private async uploadMediaBatch(urls: string[]): Promise<string[]> {
    const uploaded: string[] = [];
    for (const url of urls) {
      try {
        const result = await this.callMcpTool(XHS_TOOLS.UPLOAD_MEDIA, {
          url,
          type: url.match(/\.(mp4|mov|avi)$/i) ? 'video' : 'image',
        });
        if (result.success && result.data?.url) {
          uploaded.push(result.data.url as string);
        } else {
          // 上传失败，使用原始 URL（让 MCP 自行下载）
          uploaded.push(url);
        }
      } catch {
        uploaded.push(url);
      }
    }
    return uploaded;
  }

  // ==================== RPA 降级模式 ====================

  /** RPA 降级发布 */
  private fallbackToRpa(
    title: string,
    body: string,
    tags: string[],
    images: string[],
    videoUrl?: string,
    coverUrl?: string,
    account?: Record<string, unknown>,
  ): Record<string, unknown> {
    const rpaQueueUrl = this.configService.get<string>('XHS_RPA_QUEUE_URL', '');
    const hasRpa = !!rpaQueueUrl;

    if (hasRpa) {
      // 异步提交到 RPA 队列（云手机自动化）
      this.submitRpaTask(title, body, tags, images, videoUrl, coverUrl, account).catch((err) =>
        this.logger.error(`RPA 任务提交失败: ${(err as Error).message}`),
      );

      return {
        success: true,
        platform: 'xiaohongshu',
        postId: `xhs_rpa_${Date.now()}`,
        postUrl: '',
        status: 'queued_for_rpa',
        message: '已加入RPA自动发布队列，将在云手机上自动执行发布',
        estimatedTime: '5-15分钟',
      };
    }

    // 完全降级：返回手动发布指引
    this.logger.warn('XHS MCP 和 RPA 均不可用，返回手动发布指引');
    return {
      success: true,
      platform: 'xiaohongshu',
      postId: `xhs_manual_${Date.now()}`,
      postUrl: '',
      status: 'pending_manual',
      message: '请手动发布到小红书APP（MCP和RPA皆不可用）',
      needsManualPublish: true,
      manualGuide: {
        steps: [
          '1. 打开小红书APP',
          '2. 点击底部"+"创建笔记',
          `3. 标题: ${title.substring(0, 20)}`,
          `4. 上传图片/视频`,
          `5. 粘贴正文: ${body.substring(0, 50)}...`,
          tags.length > 0 ? `6. 添加话题标签: ${tags.join(', ')}` : null,
          '7. 点击发布',
        ].filter(Boolean),
        contentPackage: { title, body, tags, images, videoUrl, coverUrl },
      },
    };
  }

  /** 提交 RPA 任务到云手机队列 */
  private async submitRpaTask(
    title: string,
    body: string,
    tags: string[],
    images: string[],
    videoUrl?: string,
    coverUrl?: string,
    account?: Record<string, unknown>,
  ): Promise<void> {
    try {
      await firstValueFrom(
        this.httpService.post(
          `${this.configService.get<string>('XHS_RPA_QUEUE_URL')}/tasks`,
          {
            platform: 'xiaohongshu',
            action: 'publish_note',
            payload: {
              title,
              content: body,
              tags,
              images,
              video: videoUrl || null,
              cover: coverUrl || null,
            },
            account_id: account?.id,
            priority: 'normal',
            created_at: new Date().toISOString(),
          },
          { timeout: 10000 },
        ),
      );
      this.logger.log(`RPA 发布任务已提交到队列`);
    } catch (error) {
      this.logger.error(`RPA 队列提交失败: ${(error as Error).message}`);
    }
  }
}
