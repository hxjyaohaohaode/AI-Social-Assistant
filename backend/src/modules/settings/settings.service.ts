import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SystemSettingEntity } from './settings.entity';

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    @InjectRepository(SystemSettingEntity)
    private readonly settingRepo: Repository<SystemSettingEntity>,
  ) {}

  async getAll(): Promise<Record<string, string>> {
    try {
      const settings = await this.settingRepo.find();
      const result: Record<string, string> = {};
      for (const setting of settings) {
        result[setting.key] = setting.value;
      }
      return result;
    } catch (error) {
      this.logger.error(`获取系统配置失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async saveAll(data: Record<string, string>): Promise<Record<string, string>> {
    try {
      for (const [key, value] of Object.entries(data)) {
        await this.settingRepo.upsert(
          { key, value: String(value) },
          ['key'],
        );
      }
      this.logger.log(`系统配置已更新，共 ${Object.keys(data).length} 项`);
      return this.getAll();
    } catch (error) {
      this.logger.error(`保存系统配置失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }
}