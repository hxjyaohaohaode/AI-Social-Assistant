import { IsString, IsOptional, IsNumber, IsNotEmpty } from 'class-validator';

export class CreateApiKeyDto {
  @IsString()
  @IsNotEmpty()
  provider: string;

  @IsString()
  @IsNotEmpty()
  keyName: string;

  @IsString()
  @IsNotEmpty()
  apiKey: string;

  @IsString()
  @IsOptional()
  apiSecret?: string;

  @IsNumber()
  @IsOptional()
  dailyLimit?: number;
}
