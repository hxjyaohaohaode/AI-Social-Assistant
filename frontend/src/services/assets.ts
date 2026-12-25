/**
 * 资产管理 Service（聚合入口）
 *
 * 设计意图：原 assets.ts 已按业务子域拆分为多个子模块，本文件作为聚合入口，
 * 通过 `export *` 重新导出所有接口，保证所有调用方
 * `import { xxx } from '@/services/assets'` 语句零变更。
 *
 * 子模块清单：
 *   - assets-types.ts        类型定义（Asset / AssetCombination / FixedAsset 等）
 *   - assets-crud.ts         基础 CRUD（uploadAsset / getAssets / deleteAsset 等）
 *   - assets-version.ts      标签与版本管理（Task 15 SubTask 15.2）
 *   - assets-combination.ts  素材组合预设（Task 15 SubTask 15.3）
 *   - assets-fixed.ts        固定素材管理（Task 33 SubTask 33.6）
 */
export * from './assets-types';
export * from './assets-crud';
export * from './assets-version';
export * from './assets-combination';
export * from './assets-fixed';
