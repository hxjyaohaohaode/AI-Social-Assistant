/**
 * 模型路由策略服务
 *
 * 设计意图：
 *   管理 ModelProviderEntity 的 CRUD 和路由策略配置。
 *   提供按任务类型 + 优先级策略排序的 Provider 列表，
 *   供 LLMRouterService 或前端配置界面使用。
 *
 *   注意：本服务仅管理路由"配置"，不执行实际路由调用。
 *   实际路由调用由 LLMRouterService 负责。
 *
 * 信息时效：截至 2026-07-15
 */
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ModelProviderEntity, ProviderPriority, ProviderTaskType } from '../entities/model-provider.entity';
import { CreateModelProviderDto, UpdateModelProviderDto, UpdateRouteRuleDto } from '../dto/model-config.dto';
import { ApiKeyCryptoService } from './api-key-crypto.service';

@Injectable()
export class ModelRouteService {
  private readonly logger = new Logger(ModelRouteService.name);

  constructor(
    @InjectRepository(ModelProviderEntity)
    private readonly repo: Repository<ModelProviderEntity>,
    private readonly apiKeyCrypto: ApiKeyCryptoService,
  ) {}

  async findAll(): Promise<ModelProviderEntity[]> {
    try {
      return await this.repo.find({ order: { sortOrder: 'ASC', createdAt: 'DESC' } });
    } catch (error) {
      this.logger.error(`查询所有Provider失败: ${(error as Error).message}`);
      throw error;
    }
  }

  async findById(id: string): Promise<ModelProviderEntity> {
    try {
      const entity = await this.repo.findOne({ where: { id } });
      if (!entity) {
        throw new NotFoundException(`Provider ${id} 不存在`);
      }
      return entity;
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`查询Provider失败: ${(error as Error).message}`);
      throw error;
    }
  }

  async findByProviderKey(providerKey: string): Promise<ModelProviderEntity | null> {
    try {
      return await this.repo.findOne({ where: { providerKey } });
    } catch (error) {
      this.logger.error(`按Key查询Provider失败: ${(error as Error).message}`);
      throw error;
    }
  }

  async create(dto: CreateModelProviderDto): Promise<ModelProviderEntity> {
    try {
      const entity = this.repo.create({
        providerKey: dto.providerKey,
        vendor: dto.vendor,
        modelId: dto.modelId,
        displayName: dto.displayName,
        category: dto.category as ModelProviderEntity['category'],
        baseUrl: dto.baseUrl,
        apiKeyId: dto.apiKeyId,
        // 安全要求：API Key 和 Secret 必须加密后存储，禁止明文落库
        customApiKey: dto.customApiKey ? this.apiKeyCrypto.encryptApiKey(dto.customApiKey) : null,
        apiSecret: dto.apiSecret ? this.apiKeyCrypto.encryptApiKey(dto.apiSecret) : null,
        parameters: dto.parameters || {},
        priorityStrategy: (dto.priorityStrategy as ProviderPriority) || 'balanced',
        taskTypes: (dto.taskTypes as ProviderTaskType[]) || [],
        sortOrder: dto.sortOrder || 0,
        isActive: dto.isActive ?? true,
        isDefault: dto.isDefault ?? false,
        modelVersion: dto.modelVersion,
        contextWindow: dto.contextWindow || 4096,
        pricePer1kInput: dto.pricePer1kInput || 0,
        pricePer1kOutput: dto.pricePer1kOutput || 0,
        rateLimitRpm: dto.rateLimitRpm || 60,
        docUrl: dto.docUrl,
      });
      return await this.repo.save(entity);
    } catch (error) {
      this.logger.error(`创建Provider失败: ${(error as Error).message}`);
      throw error;
    }
  }

  async update(id: string, dto: UpdateModelProviderDto): Promise<ModelProviderEntity> {
    try {
      const entity = await this.findById(id);
      this.applyUpdateFields(entity, dto);
      return await this.repo.save(entity);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`更新Provider失败: ${(error as Error).message}`);
      throw error;
    }
  }

  private applyUpdateFields(entity: ModelProviderEntity, dto: UpdateModelProviderDto): void {
    if (dto.vendor !== undefined) entity.vendor = dto.vendor;
    if (dto.modelId !== undefined) entity.modelId = dto.modelId;
    if (dto.displayName !== undefined) entity.displayName = dto.displayName;
    if (dto.category !== undefined) entity.category = dto.category as ModelProviderEntity['category'];
    if (dto.baseUrl !== undefined) entity.baseUrl = dto.baseUrl;
    if (dto.apiKeyId !== undefined) entity.apiKeyId = dto.apiKeyId;
    if (dto.customApiKey !== undefined) {
      entity.customApiKey = this.apiKeyCrypto.encryptApiKey(dto.customApiKey);
    }
    if (dto.apiSecret !== undefined) {
      entity.apiSecret = this.apiKeyCrypto.encryptApiKey(dto.apiSecret);
    }
    if (dto.parameters !== undefined) entity.parameters = dto.parameters;
    if (dto.priorityStrategy !== undefined) entity.priorityStrategy = dto.priorityStrategy as ProviderPriority;
    if (dto.taskTypes !== undefined) entity.taskTypes = dto.taskTypes as ProviderTaskType[];
    if (dto.sortOrder !== undefined) entity.sortOrder = dto.sortOrder;
    if (dto.isActive !== undefined) entity.isActive = dto.isActive;
    if (dto.isDefault !== undefined) entity.isDefault = dto.isDefault;
    if (dto.modelVersion !== undefined) entity.modelVersion = dto.modelVersion;
    if (dto.contextWindow !== undefined) entity.contextWindow = dto.contextWindow;
    if (dto.pricePer1kInput !== undefined) entity.pricePer1kInput = dto.pricePer1kInput;
    if (dto.pricePer1kOutput !== undefined) entity.pricePer1kOutput = dto.pricePer1kOutput;
    if (dto.rateLimitRpm !== undefined) entity.rateLimitRpm = dto.rateLimitRpm;
  }

  async delete(id: string): Promise<void> {
    try {
      const entity = await this.findById(id);
      await this.repo.remove(entity);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`删除Provider失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 更新路由策略：优先级、任务类型、排序、启用状态
   */
  async updateRouteRule(dto: UpdateRouteRuleDto): Promise<ModelProviderEntity> {
    try {
      const entity = await this.findByProviderKey(dto.providerKey);
      if (!entity) {
        throw new NotFoundException(`Provider key ${dto.providerKey} 不存在`);
      }
      if (dto.priorityStrategy !== undefined) {
        entity.priorityStrategy = dto.priorityStrategy as ProviderPriority;
      }
      if (dto.taskTypes !== undefined) {
        entity.taskTypes = dto.taskTypes as ProviderTaskType[];
      }
      if (dto.sortOrder !== undefined) entity.sortOrder = dto.sortOrder;
      if (dto.isActive !== undefined) entity.isActive = dto.isActive;
      if (dto.isDefault !== undefined) entity.isDefault = dto.isDefault;
      return await this.repo.save(entity);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.error(`更新路由策略失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /**
   * 获取按优先级策略排序的 Provider 列表
   * 设计意图：按 taskType 过滤 + 按 strategy 排序
   */
  async getOrderedProviders(
    taskType?: string,
    strategy?: string,
  ): Promise<ModelProviderEntity[]> {
    try {
      let query = this.repo
        .createQueryBuilder('p')
        .where('p.is_active = :active', { active: true });

      if (taskType) {
        // taskTypes 是 simple-json 数组，使用 LIKE 过滤
        query = query.andWhere('p.task_types LIKE :taskType', {
          taskType: `%"${taskType}"%`,
        });
      }

      if (strategy === 'low-cost') {
        query = query.orderBy('p.price_per_1k_input', 'ASC');
      } else if (strategy === 'high-quality') {
        query = query.orderBy('p.context_window', 'DESC');
      } else {
        query = query.orderBy('p.sort_order', 'ASC');
      }

      return await query.getMany();
    } catch (error) {
      this.logger.error(`获取排序Provider列表失败: ${(error as Error).message}`);
      throw error;
    }
  }
}
