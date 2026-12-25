/**
 * 精灵状态图标统一导出
 *
 * 设计意图：作为 SpriteAssistant/icons 目录的统一出口，
 * 外部消费者只需从此处导入，无需关心内部文件结构。
 * 所有图标共享统一的视觉语言（stroke-width 1.5、viewBox 24x24、round 线帽）。
 *
 * 7 个状态图标对应系统精灵的状态机：
 *   dormant   → 休眠（替代 👀）
 *   standby   → 待命（替代 😊）
 *   thinking  → 思考（替代 🧐）
 *   searching → 检索（替代 🔎）
 *   generating→ 生成（替代 🎓）
 *   complete  → 完成（替代 😃）
 *   failed    → 失败（替代 😭）
 */
export { default as DormantIcon } from './DormantIcon';
export { default as StandbyIcon } from './StandbyIcon';
export { default as ThinkingIcon } from './ThinkingIcon';
export { default as SearchingIcon } from './SearchingIcon';
export { default as GeneratingIcon } from './GeneratingIcon';
export { default as CompleteIcon } from './CompleteIcon';
export { default as FailedIcon } from './FailedIcon';
export { default as SpriteStateIcon } from './SpriteStateIcon';
export type { SpriteState } from './SpriteStateIcon';
