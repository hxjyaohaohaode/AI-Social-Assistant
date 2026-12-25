import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * 路由性能指标上报 DTO —— 对齐前端 src/utils/route-performance.ts 的实际 payload。
 *
 * 前端契约（sendBeacon / fetch，Content-Type: application/json）：
 *   {
 *     "metrics": [
 *       { "type": "route_load", "pathname": "/x", "duration": 123.4,
 *         "exceeded": false, "timestamp": 1699999999999 },
 *       { "type": "api_timing", "url": "/api/x", "method": "GET",
 *         "duration": 456.7, "status": 200, "exceeded": false,
 *         "timestamp": 1699999999999 }
 *     ],
 *     "userAgent": "Mozilla/..."
 *   }
 *
 * 设计意图：
 *   - route_load 与 api_timing 为联合类型，共用一个宽松 DTO（互斥字段声明为可选），
 *     type 字段用 IsIn 白名单收窄，落库前由 service 按 type 分派
 *   - 全局 ValidationPipe 为 whitelist + forbidNonWhitelisted，
 *     DTO 必须穷举前端全部字段，未知字段直接 400（防脏数据入库）
 *
 * 信息时效：截至 2026-08-14（Task 2.3 / M-04）
 */
export class RoutePerformanceMetricDto {
  /** 指标类型：路由加载 / API 请求耗时 */
  @IsIn(['route_load', 'api_timing'])
  type: 'route_load' | 'api_timing';

  /** 路由路径（type=route_load 时存在） */
  @IsOptional()
  @IsString()
  @MaxLength(512)
  pathname?: string;

  /** 请求 URL（type=api_timing 时存在） */
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  url?: string;

  /** HTTP 方法（type=api_timing 时存在） */
  @IsOptional()
  @IsString()
  @Length(1, 10)
  method?: string;

  /** HTTP 状态码（type=api_timing 时存在） */
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(599)
  status?: number;

  /** 时长（毫秒，performance.now() 差值，允许小数） */
  @IsNumber()
  @Min(0)
  @Max(600_000)
  duration: number;

  /** 是否超过前端阈值（route_load>3000ms / api>2000ms） */
  @IsBoolean()
  exceeded: boolean;

  /** 客户端时间戳（epoch ms） */
  @IsInt()
  @Min(0)
  timestamp: number;
}

export class ReportRoutePerformanceDto {
  /** 批量指标（前端队列满 10 条或 5 秒定时 flush） */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => RoutePerformanceMetricDto)
  metrics: RoutePerformanceMetricDto[];

  /** 浏览器 User-Agent（用于设备维度聚合，可选兜底 'unknown'） */
  @IsOptional()
  @IsString()
  @MaxLength(512)
  userAgent?: string;
}
