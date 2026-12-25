/**
 * 品牌舆情公关前端类型定义（V4 P4 Task 23-26）— 聚合入口。
 *
 * 设计说明：
 *   本文件是「路径兼容层」，将分散在 sentiment/ 目录下的子模块统一导出，
 *   使外部引用方仍可使用 `import { ... } from '@/types/sentiment'`，
 *   无需感知内部拆分结构。
 *
 * 子模块划分：
 *   - monitor.ts       舆情监控（Task 23）
 *   - alert.ts         舆情预警系统（Task 24）
 *   - crisis.ts        危机公关（Task 25）
 *   - brand-health.ts  品牌健康度（Task 26）
 *   - labels.ts        标签映射常量（中文显示 + Tag 颜色）
 *
 * 与后端实体保持一致：
 * - backend/src/modules/sentiment/entities/*.entity.ts
 * - backend/src/modules/crisis-pr/entities/*.entity.ts
 * - backend/src/modules/brand-health/entities/*.entity.ts
 *
 * 信息时效：截至 2026-07-15
 */

export * from './sentiment/monitor';
export * from './sentiment/alert';
export * from './sentiment/crisis';
export * from './sentiment/brand-health';
export * from './sentiment/labels';
