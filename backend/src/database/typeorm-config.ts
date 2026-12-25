import { ConfigService } from '@nestjs/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { getDatabaseConfig } from '../config/database.config';

export const typeOrmConfigProvider = {
  provide: 'TYPEORM_CONFIG',
  useFactory: (configService: ConfigService): TypeOrmModuleOptions => {
    return getDatabaseConfig(configService);
  },
  inject: [ConfigService],
};
