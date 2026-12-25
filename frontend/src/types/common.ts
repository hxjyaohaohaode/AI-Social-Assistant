/**
 * 前端通用类型工具集合
 *
 * 设计意图：
 *   1. 集中暴露跨模块共享的通用类型，避免在每个 Service 文件中重复定义
 *   2. ApiResponse / PaginatedResponse 仍保留在 @/types/api.ts 作为权威定义，
 *      本文件仅做 re-export，方便从单一入口 import
 *   3. Option<T> 为新增的"可选值"工具类型，用于显式表达"可能为空"的语义
 *
 * 使用示例：
 *   ```ts
 *   import type { ApiResponse, PaginatedResponse, Option } from '@/types/common';
 *
 *   async function getUser(id: string): Promise<ApiResponse<User>> { ... }
 *   function findUser(name: string): Option<User> { ... }
 *   ```
 *
 * 约束：
 *   - 严格遵守 TypeScript 严格模式，禁用 any
 *   - 所有类型均为纯类型（无运行时副作用），import 不增加 bundle 体积
 *
 * 信息时效：截至 2026-07-18
 */

// 复用 api.ts 中的权威定义，避免类型重复
export type { ApiResponse, PaginatedResponse, ErrorResponse } from './api';

/**
 * "可选值"工具类型：表示一个值可能不存在。
 *
 * - T：值存在
 * - null：显式空值（业务语义：这里没有值）
 * - undefined：值未提供（变量未初始化 / 字段未传递）
 *
 * 设计意图：
 *   1. 显式表达"可能为空"的语义，比 `T | undefined` 更完整
 *   2. 与 Rust 的 `Option<T>` 概念一致，便于函数式组合
 *   3. 与 Optional<T>（Java）类比，但保持 JS 的 null/undefined 二元区分
 *
 * 使用示例：
 *   ```ts
 *   function findUser(id: string): Option<User> {
 *     const user = users.get(id);
 *     return user ?? null;
 *   }
 *
 *   const u = findUser('123');
 *   if (u === null) {
 *     console.log('用户不存在');
 *   } else {
 *     console.log(u.name);
 *   }
 *   ```
 */
export type Option<T> = T | null | undefined;
