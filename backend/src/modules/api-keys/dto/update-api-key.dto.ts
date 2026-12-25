import { IsString, IsOptional, IsNumber, IsBoolean } from 'class-validator';

export class UpdateApiKeyDto {
  @IsString()
  @IsOptional()
  keyName?: string;

  @IsString()
  @IsOptional()
  apiKey?: string;

  @IsString()
  @IsOptional()
  apiSecret?: string;

  @IsNumber()
  @IsOptional()
  dailyLimit?: number;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
