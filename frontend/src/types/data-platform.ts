/**
 * 数据中台与治理前端类型定义（V4 P10 Task 53-57）— 聚合入口。
 *
 * 设计说明：
 *   本文件是「路径兼容层」，将分散在 data-platform/ 目录下的子模块统一导出，
 *   使外部引用方仍可使用 `import { ... } from '@/types/data-platform'`，
 *   无需感知内部拆分结构。
 *
 * 子模块划分：
 *   - asset.ts        数据资产管理（Task 53）
 *   - lineage.ts      数据血缘追踪（Task 54）
 *   - quality.ts      数据质量监控（Task 55）
 *   - master-data.ts  主数据管理（Task 56）
 *   - governance.ts   数据治理体系（Task 57）
 *   - labels.ts       标签映射常量（中文显示 + Tag 颜色）
 *
 * 与后端实体保持一致：
 * - backend/src/modules/data-platform/entities/*.entity.ts
 *
 * 信息时效：截至 2026-07-17
 */

export * from './data-platform/asset';
export * from './data-platform/lineage';
export * from './data-platform/quality';
export * from './data-platform/master-data';
export * from './data-platform/governance';
export * from './data-platform/labels';
