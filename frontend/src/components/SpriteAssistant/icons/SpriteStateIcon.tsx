/**
 * 状态图标映射组件
 *
 * 设计意图：将精灵状态机（SpriteState）与具体图标组件解耦，
 * 外部只需传入 state 字符串即可获得对应图标，
 * 避免在每个使用处都写 switch/case 或查表逻辑。
 *
 * 用法：
 *   <SpriteStateIcon state="thinking" size={28} color="var(--accent-indigo)" />
 *   <SpriteStateIcon state={spriteState} />
 *
 * 注意：本组件的 SpriteState 类型使用了 standby/complete 命名，
 * 与现有 SpriteAssistant/index.tsx 中的 ready/done 存在命名差异。
 * 集成时需通过状态映射层适配（ready → standby, done → complete）。
 */
import React from 'react';
import { DormantIcon, StandbyIcon, ThinkingIcon, SearchingIcon, GeneratingIcon, CompleteIcon, FailedIcon } from './';

/** 精灵状态机：7 个状态的完整枚举 */
export type SpriteState = 'dormant' | 'standby' | 'thinking' | 'searching' | 'generating' | 'complete' | 'failed';

/** 状态 → 图标组件映射表 */
const iconMap: Record<SpriteState, React.FC<{ size?: number; color?: string }>> = {
  dormant: DormantIcon,
  standby: StandbyIcon,
  thinking: ThinkingIcon,
  searching: SearchingIcon,
  generating: GeneratingIcon,
  complete: CompleteIcon,
  failed: FailedIcon,
};

interface Props {
  /** 精灵当前状态 */
  state: SpriteState;
  /** 图标尺寸（px），默认 24 */
  size?: number;
  /** 图标颜色，默认 currentColor（继承父级 color） */
  color?: string;
}

const SpriteStateIcon: React.FC<Props> = ({ state, size = 24, color = 'currentColor' }) => {
  const Icon = iconMap[state];
  return <Icon size={size} color={color} />;
};

export default SpriteStateIcon;
