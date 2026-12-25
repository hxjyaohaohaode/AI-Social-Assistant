import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Web Vitals 指标上报 DTO —— 对齐前端 src/utils/performance-monitor.ts 的实际 payload。
 *
 * 前端契约（sendBeacon / fetch）：
 *   {
 *     "metrics": [
 *       { "name": "LCP", "value": 1234.5, "rating": "good",
 *         "id": "v3-...", "timestamp": 1699999999999, "pathname": "/dashboard" }
 *     ],
 *     "userAgent": "Mozilla/...",
 *     "viewport": { "width": 1920, "height": 1080 }
 *   }
 *
 * 说明：
 *   - name 白名单为 web-vitals v4 六大核心指标（LCP/FID/CLS/FCP/TTFB/INP）
 *   - rating 为库内建三级评分
 *   - viewport 可为 null（前端 SSR/无 window 兜底分支）
 *
 * 信息时效：截至 2026-08-14（Task 2.3 / M-04，web-vitals v4 API）
 */
export class ViewportDto {
  @IsInt()
  @Min(0)
  @Max(76_800)
  width: number;

  @IsInt()
  @Min(0)
  @Max(76_800)
  height: number;
}

export class WebVitalMetricDto {
  /** 指标名（web-vitals v4 六项） */
  @IsIn(['LCP', 'FID', 'CLS', 'FCP', 'TTFB', 'INP'])
  name: 'LCP' | 'FID' | 'CLS' | 'FCP' | 'TTFB' | 'INP';

  /** 指标值（毫秒；CLS 为无量纲小数） */
  @IsNumber()
  @Min(0)
  @Max(3_600_000)
  value: number;

  /** 评分等级 */
  @IsIn(['good', 'needs-improvement', 'poor'])
  rating: 'good' | 'needs-improvement' | 'poor';

  /** web-vitals 库生成的采集唯一标识 */
  @IsString()
  @MaxLength(64)
  id: string;

  /** 客户端时间戳（epoch ms） */
  @IsInt()
  @Min(0)
  timestamp: number;

  /** 采集时页面路径 */
  @IsString()
  @MaxLength(512)
  pathname: string;
}

export class ReportWebVitalsDto {
  /** 批量指标（前端队列满 10 条或 5 秒定时 flush） */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => WebVitalMetricDto)
  metrics: WebVitalMetricDto[];

  /** 浏览器 User-Agent */
  @IsOptional()
  @IsString()
  @MaxLength(512)
  userAgent?: string;

  /** 视口尺寸（可为 null） */
  @IsOptional()
  @ValidateNested()
  @Type(() => ViewportDto)
  viewport?: ViewportDto | null;
}
