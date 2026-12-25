import { Injectable, Logger } from '@nestjs/common';
import { PlatformAdapter } from '../interfaces/platform-adapter.interface';

@Injectable()
export class PlatformAdapterFactory {
  private readonly logger = new Logger(PlatformAdapterFactory.name);
  private readonly adapters = new Map<string, PlatformAdapter>();

  register(adapter: PlatformAdapter): void {
    this.adapters.set(adapter.platform, adapter);
    this.logger.log(`平台适配器已注册: ${adapter.platform}`);
  }

  get(platform: string): PlatformAdapter {
    const adapter = this.adapters.get(platform);
    if (!adapter) {
      throw new Error(`未找到平台适配器: ${platform}`);
    }
    return adapter;
  }

  has(platform: string): boolean {
    return this.adapters.has(platform);
  }

  getAll(): PlatformAdapter[] {
    return Array.from(this.adapters.values());
  }
}
