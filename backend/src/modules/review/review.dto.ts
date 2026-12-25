import {
  IsString,
  IsOptional,
  IsEnum,
  IsNotEmpty,
  IsArray,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class SubmitReviewDto {
  @ApiProperty({ description: '内容 ID' })
  @IsString()
  @IsNotEmpty()
  contentId: string;

  @ApiProperty({ description: '内容标题' })
  @IsString()
  @IsOptional()
  contentTitle?: string;

  @ApiProperty({ description: '目标平台' })
  @IsString()
  platform: string;

  @ApiPropertyOptional({ description: '审核类型', enum: ['pre_publish', 'post_publish', 'appeal'] })
  @IsEnum(['pre_publish', 'post_publish', 'appeal'])
  @IsOptional()
  reviewType?: 'pre_publish' | 'post_publish' | 'appeal';
}

export class ReviewActionDto {
  @ApiProperty({ description: '审核人意见' })
  @IsString()
  @IsOptional()
  comment?: string;

  @ApiPropertyOptional({ description: '驳回原因分类' })
  @IsString()
  @IsOptional()
  rejectReason?: string;

  @ApiPropertyOptional({ description: '修改建议', type: [String] })
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  suggestions?: string[];
}
