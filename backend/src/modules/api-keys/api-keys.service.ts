import { Injectable, NotFoundException, Logger, BadRequestException, Inject, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { instanceToPlain } from 'class-transformer';
import { ApiKeyEntity } from './entities/api-key.entity';
import { CreateApiKeyDto } from './dto/create-api-key.dto';
import { UpdateApiKeyDto } from './dto/update-api-key.dto';
import { SecurityService } from '../matrix/services/security.service';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';

/**
 * 安全审计深度修复（2026-07-31 v2）：
 *
 * 原实现仅依赖 controller 层 `@UseInterceptors(ClassSerializerInterceptor)`
 * + entity 层 `@Exclude()` 剥离 `encryptedKey`。该方案存在以下隐性风险：
 *
 *   1. ClassSerializerInterceptor 对 plain object 容器（如 `{items, total}`）
 *      中的嵌套 entity 实例是否递归应用 @Exclude，依赖 class-transformer 版本
 *      与 enableImplicitConversion 配置，行为不稳定。
 *   2. 全局 TransformInterceptor 在 ClassSerializerInterceptor 外层包装
 *      `{code, message, data}`，若拦截器顺序变化或新增其他拦截器，@Exclude
 *      可能失效。
 *   3. 任何未来在 controller 之外（如定时任务、事件处理器）调用 findAll 的
 *      路径都将绕过 controller 级拦截器，直接泄露密文。
 *
 * 修复方案：在 service 层显式剥离 encryptedKey，建立主防线。controller 层
 * @Exclude + ClassSerializerInterceptor 保留作为纵深防御（defense-in-depth）。
 *
 * 实现说明：
 *   使用 `instanceToPlain(entity)` 触发 @Exclude 装饰器，返回的 plain object
 *   自动剔除 encryptedKey 字段。返回类型仍标注为 ApiKeyEntity（结构等价，
 *   ApiKeyEntity 无实例方法，plain object 可安全替代）。
 */
@Injectable()
export class ApiKeysService {
  private readonly logger = new Logger(ApiKeysService.name);

  constructor(
    @InjectRepository(ApiKeyEntity)
    private readonly apiKeyRepo: Repository<ApiKeyEntity>,
    @Inject(forwardRef(() => SecurityService))
    private readonly securityService: SecurityService,
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
  ) { }

  /**
   * 防御性剥离 encryptedKey。
   *
   * 设计意图：
   *   不依赖 ClassSerializerInterceptor 的隐式行为，在 service 层显式剥离，
   *   确保 encryptedKey 100% 不会通过 HTTP 响应泄露。
   *
   * 实现说明：
   *   `instanceToPlain` 应用 class-transformer 的 @Exclude 装饰器，返回不含
   *   encryptedKey 字段的 plain object。返回类型标注为 ApiKeyEntity 以兼容
   *   现有调用方（controller、契约类型），ApiKeyEntity 无实例方法，plain
   *   object 可安全替代。
   *
   *   原始 entity 不被修改（findById/testConnection/getDecryptedKey/incrementUsage
   *   等内部方法仍需访问 encryptedKey），剥离仅作用于对外返回值。
   */
  private toSafeEntity(entity: ApiKeyEntity): ApiKeyEntity {
    return instanceToPlain(entity) as ApiKeyEntity;
  }

  async create(dto: CreateApiKeyDto, userId: string): Promise<ApiKeyEntity> {
    try {
      const combinedKey = dto.apiSecret
        ? `${dto.apiKey}:${dto.apiSecret}`
        : dto.apiKey;
      const encryptedKey = this.securityService.encrypt(combinedKey);

      const entity = this.apiKeyRepo.create({
        provider: dto.provider,
        keyName: dto.keyName,
        encryptedKey,
        dailyLimit: dto.dailyLimit,
        createdBy: userId,
      });

      const saved = await this.apiKeyRepo.save(entity);
      // 显式剥离密文，不依赖拦截器（深度修复 P2）
      return this.toSafeEntity(saved);
    } catch (error) {
      this.logger.error(`创建API Key失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 批量导入 API Key（Task 2.2 / H-05：ApiKeyManager 导入入口的真实后端）
   *
   * 输入格式（每行一条，容忍 , 与 = 分隔符）：
   *   key
   *   key:secret        （双 Key 供应商，如 kling/jimeng）
   *   key,label         （末段作为 keyName 备注）
   * 空行与 # 注释行跳过；逐条复用 create（加密 + createdBy 归属），
   * 单条失败计入 details 不中断整体（幂等语义：已导入行不回滚）。
   *
   * P1（2026-08）滥用防护：
   *   - content ≤ 64KB（UTF-8 字节数），超限抛 400
   *   - 有效行数 ≤ 500 行，超限抛 400
   *   防止单次请求携带超大文本触发逐条 create 的加密/DB 写入风暴。
   */
  async batchImport(
    provider: string,
    content: string,
    userId: string,
  ): Promise<{ imported: number; failed: number; details: Array<{ line: number; reason: string }> }> {
    const MAX_CONTENT_BYTES = 64 * 1024;
    const MAX_LINES = 500;

    if (typeof content !== 'string' || content.length === 0) {
      throw new BadRequestException('导入内容不能为空');
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_CONTENT_BYTES) {
      throw new BadRequestException(`导入内容超过大小限制（最大 ${MAX_CONTENT_BYTES / 1024}KB）`);
    }

    const lines = content
      .split(/\r?\n/)
      .map((line, index) => ({ raw: line.trim(), line: index + 1 }))
      .filter((item) => item.raw.length > 0 && !item.raw.startsWith('#'));

    if (lines.length > MAX_LINES) {
      throw new BadRequestException(`单次最多导入 ${MAX_LINES} 条（当前 ${lines.length} 条）`);
    }

    const details: Array<{ line: number; reason: string }> = [];
    let imported = 0;
    let seq = 1;
    for (const item of lines) {
      try {
        const parts = item.raw.split(/[,=]/);
        const keyPart = parts[0].trim();
        const label = parts.length > 1 ? parts[parts.length - 1].trim() : '';
        // key:secret 双 Key 形态（无分隔符备注时按冒号拆分）
        let apiKey = keyPart;
        let apiSecret: string | undefined;
        if (keyPart.includes(':') && !label) {
          const [k, s] = keyPart.split(':', 2);
          apiKey = k;
          apiSecret = s;
        }
        if (!apiKey) {
          details.push({ line: item.line, reason: 'Key 为空' });
          continue;
        }
        await this.create(
          {
            provider,
            keyName: label || `${provider}-import-${seq}`,
            apiKey,
            ...(apiSecret ? { apiSecret } : {}),
          },
          userId,
        );
        imported += 1;
        seq += 1;
      } catch (err) {
        details.push({ line: item.line, reason: (err as Error).message });
      }
    }
    this.logger.log(`批量导入API Key: provider=${provider} imported=${imported} failed=${details.length} by=${userId}`);
    return { imported, failed: details.length, details };
  }
  async findAll(page = 1, limit = 20): Promise<{ items: ApiKeyEntity[]; total: number }> {
    try {
      const [items, total] = await this.apiKeyRepo.findAndCount({
        skip: (page - 1) * limit,
        take: limit,
        order: { createdAt: 'DESC' },
      });
      // 显式剥离每个 entity 的密文，不依赖拦截器递归处理嵌套数组（深度修复 P2）
      return { items: items.map(item => this.toSafeEntity(item)), total };
    } catch (error) {
      this.logger.error(`查询API Key列表失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async findById(id: string): Promise<ApiKeyEntity> {
    try {
      const entity = await this.apiKeyRepo.findOne({ where: { id } });
      if (!entity) {
        throw new NotFoundException(`API Key ${id} 不存在`);
      }
      // 注意：findById 是内部方法，被 testConnection/getDecryptedKey/incrementUsage
      // 调用，这些方法需要访问 encryptedKey。故此处不剥离，剥离仅作用于对外
      // 返回的 create/findAll/update 方法。
      return entity;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询API Key详情失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async update(id: string, dto: UpdateApiKeyDto): Promise<ApiKeyEntity> {
    try {
      const entity = await this.findById(id);

      if (dto.keyName !== undefined) entity.keyName = dto.keyName;
      if (dto.dailyLimit !== undefined) entity.dailyLimit = dto.dailyLimit;
      if (dto.isActive !== undefined) entity.isActive = dto.isActive;

      if (dto.apiKey) {
        const combinedKey = dto.apiSecret
          ? `${dto.apiKey}:${dto.apiSecret}`
          : dto.apiKey;
        entity.encryptedKey = this.securityService.encrypt(combinedKey);
      }

      const saved = await this.apiKeyRepo.save(entity);
      // 显式剥离密文，不依赖拦截器（深度修复 P2）
      return this.toSafeEntity(saved);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`更新API Key失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async remove(id: string): Promise<void> {
    try {
      const entity = await this.findById(id);
      await this.apiKeyRepo.remove(entity);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`删除API Key失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async testConnection(id: string): Promise<{ success: boolean; message: string; latency?: number }> {
    try {
      const entity = await this.findById(id);
      if (!entity.isActive) {
        throw new BadRequestException('该API Key已禁用');
      }

      const decrypted = this.securityService.decrypt(entity.encryptedKey);
      const parts = decrypted.split(':');
      const apiKey = parts[0];
      const apiSecret = parts.length > 1 ? parts[1] : undefined;

      const startTime = Date.now();

      switch (entity.provider) {
        case 'kling': {
          await firstValueFrom(
            this.httpService.get('https://api.klingai.com/v1/videos/generations', {
              headers: {
                'X-Access-Key': apiKey,
                'X-Secret-Key': apiSecret || '',
              },
              timeout: 10000,
            }),
          );
          break;
        }
        case 'deepseek': {
          await firstValueFrom(
            this.httpService.get('https://api.deepseek.com/models', {
              headers: { Authorization: `Bearer ${apiKey}` },
              timeout: 10000,
            }),
          );
          break;
        }
        case 'coze': {
          await firstValueFrom(
            this.httpService.get('https://api.coze.cn/v1/workflows', {
              headers: { Authorization: `Bearer ${apiKey}` },
              timeout: 10000,
            }),
          );
          break;
        }
        case 'tongyi': {
          await firstValueFrom(
            this.httpService.post('https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis',
              { model: 'wanx2.1-t2i-turbo', input: { prompt: 'test' }, parameters: { size: '1024*1024', n: 1 } },
              { headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, timeout: 15000 },
            ),
          );
          break;
        }
        default: {
          await firstValueFrom(
            this.httpService.get(`https://api.${entity.provider}.com/health`, {
              headers: { Authorization: `Bearer ${apiKey}` },
              timeout: 10000,
            }),
          );
        }
      }

      const latency = Date.now() - startTime;
      return { success: true, message: '连接测试成功', latency };
    } catch (error) {
      this.logger.warn(`API Key连接测试失败: ${(error as Error).message}`);
      return { success: false, message: `连接测试失败: ${(error as Error).message}` };
    }
  }

  async getDecryptedKey(id: string): Promise<{ apiKey: string; apiSecret?: string }> {
    const entity = await this.findById(id);
    const decrypted = this.securityService.decrypt(entity.encryptedKey);
    const parts = decrypted.split(':');
    return {
      apiKey: parts[0],
      apiSecret: parts.length > 1 ? parts[1] : undefined,
    };
  }

  async loadActiveKeysByProvider(provider: string): Promise<ApiKeyEntity[]> {
    return this.apiKeyRepo.find({
      where: { provider, isActive: true },
    });
  }

  async loadAllKeys(): Promise<ApiKeyEntity[]> {
    return this.apiKeyRepo.find();
  }

  async incrementUsage(id: string): Promise<void> {
    const entity = await this.findById(id);

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const lastReset = new Date(entity.lastResetAt);
    lastReset.setHours(0, 0, 0, 0);

    if (today.getTime() !== lastReset.getTime()) {
      entity.usedToday = 1;
      entity.lastResetAt = today;
    } else {
      entity.usedToday += 1;
    }

    await this.apiKeyRepo.save(entity);
  }

  getProviders() {
    return [
      {
        provider: 'deepseek',
        name: 'DeepSeek',
        description: 'AI对话 / 文案生成 / Agent推理 / 深度思考',
        needsSecret: false,
        apiKeyLabel: 'API Key',
        apiKeyPlaceholder: 'sk-xxxxxxxxxxxxxxxx',
        docUrl: 'https://platform.deepseek.com/api_keys',
        registerUrl: 'https://platform.deepseek.com/',
        statusUrl: 'https://status.deepseek.com/',
        pricingUrl: 'https://platform.deepseek.com/pricing',
        setupGuide: '注册DeepSeek账号后在API Keys页面创建密钥，复制sk-开头的Key即可。',
        // 已下线模型清理：deepseek-chat/deepseek-reasoner → deepseek-v4-pro/flash
        models: ['deepseek-v4-pro', 'deepseek-v4-flash'],
      },
      {
        provider: 'kling',
        name: '可灵AI (Kling)',
        description: '视频生成（文生视频/图生视频/视频生视频/长视频）',
        needsSecret: true,
        apiKeyLabel: 'Access Key',
        apiKeyPlaceholder: '输入Access Key',
        secretLabel: 'Secret Key',
        secretPlaceholder: '输入Secret Key',
        docUrl: 'https://platform.klingai.com/docs',
        registerUrl: 'https://platform.klingai.com/',
        statusUrl: 'https://platform.klingai.com/',
        pricingUrl: 'https://platform.klingai.com/pricing',
        setupGuide: '注册可灵AI平台账号后，在"个人中心-API密钥"中获取Access Key和Secret Key。视频生成按秒计费，请合理设置每日限额。',
        models: ['kling-v1', 'kling-v1-5', 'kling-v2'],
      },
      {
        provider: 'jimeng',
        name: '即梦AI (Jimeng)',
        description: '图片生成（文生图/图生图/多图融合），火山引擎视觉智能',
        needsSecret: true,
        apiKeyLabel: 'Access Key',
        apiKeyPlaceholder: '输入Access Key',
        secretLabel: 'Secret Key',
        secretPlaceholder: '输入Secret Key',
        docUrl: 'https://www.volcengine.com/docs/6791',
        registerUrl: 'https://console.volcengine.com/',
        statusUrl: 'https://console.volcengine.com/',
        pricingUrl: 'https://www.volcengine.com/docs/6791/1329509',
        setupGuide: '登录火山引擎控制台，开通"即梦AI"服务，在"访问控制-IAM"中获取Access Key和Secret Key。',
        models: ['jimeng-t2i-v2', 'jimeng-i2i-v2'],
      },
      {
        provider: 'tongyi',
        name: '通义万相',
        description: '图片生成（备用），阿里云DashScope',
        needsSecret: false,
        apiKeyLabel: 'API Key',
        apiKeyPlaceholder: 'sk-xxxxxxxxxxxxxxxx',
        docUrl: 'https://help.aliyun.com/document_detail/2712535.html',
        registerUrl: 'https://dashscope.console.aliyun.com/',
        statusUrl: 'https://status.aliyun.com/',
        pricingUrl: 'https://help.aliyun.com/document_detail/2712570.html',
        setupGuide: '登录阿里云DashScope控制台，在"API-KEY管理"中创建密钥。',
        // 已下线模型清理：wanx-v1 → wanxiang-2.1
        models: ['wanxiang-2.1'],
      },
      {
        provider: 'mimo',
        name: 'MiMo (小米)',
        description: '提示词优化 / 多模态理解 / AI推理',
        needsSecret: false,
        apiKeyLabel: 'API Key',
        apiKeyPlaceholder: '输入API Key',
        docUrl: 'https://mimo.xiaomi.com/',
        registerUrl: 'https://mimo.xiaomi.com/',
        statusUrl: 'https://mimo.xiaomi.com/',
        pricingUrl: 'https://mimo.xiaomi.com/pricing',
        setupGuide: '注册小米MiMo平台账号后在API管理页面获取密钥。',
        models: ['mimo-v1'],
      },
      {
        provider: 'coze',
        name: 'Coze',
        description: '数据采集与分析工作流',
        needsSecret: false,
        apiKeyLabel: 'Access Token',
        apiKeyPlaceholder: 'pat_xxxxxxxxxxxxxxxx',
        docUrl: 'https://www.coze.com/docs',
        registerUrl: 'https://www.coze.com/',
        statusUrl: 'https://www.coze.com/',
        pricingUrl: 'https://www.coze.com/pricing',
        setupGuide: '注册Coze平台后在"个人设置-访问令牌"中创建Personal Access Token。',
        models: ['coze-workflow'],
      },
    ];
  }
}
