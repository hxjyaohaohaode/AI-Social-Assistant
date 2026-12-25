import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';
import { ContentEntity } from '../content/entities/content.entity';
import { PlatformAccountEntity } from '../matrix/entities/platform-account.entity';
import { CollectedContentEntity } from '../collection/entities/collected-content.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([ContentEntity, PlatformAccountEntity, CollectedContentEntity]),
  ],
  controllers: [SearchController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}
