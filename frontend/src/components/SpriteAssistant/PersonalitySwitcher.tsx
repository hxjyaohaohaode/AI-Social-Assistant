import React, { useState, useCallback } from 'react';
import { Check } from 'lucide-react';
import { PERSONALITIES, getPersonality } from './personalities';
import type { PersonalityType, Personality } from './personalities';

/**
 * Task 23.2: 人格切换器
 *
 * 设计意图：
 * - 圆形头像列表，黏土拟态质感（规范 4.4：圆角 16-32px + 柔和内外阴影）
 * - 当前人格高亮：主色 3px 边框 + 微微浮起（translateY -2px）
 * - 切换动画：淡入淡出 200ms（规范 6.1 微交互时长）
 * - Spring 物理动画：cubic-bezier(0.22, 1, 0.36, 1)
 * - 无 Emoji 图标，使用渐变色块头像（规范 5.1 Emoji 禁令）
 *
 * 视觉规范遵循：
 * - 玻璃质感容器：backdrop-filter blur(20px) + rgba(250,249,247,0.78)
 * - 浅色配色方案
 * - 无边框设计（规范 7.1）
 */
interface PersonalitySwitcherProps {
    /** 当前激活的人格类型 */
    current: PersonalityType;
    /** 切换人格回调 */
    onChange: (type: PersonalityType) => void;
}

const PersonalitySwitcher: React.FC<PersonalitySwitcherProps> = ({ current, onChange }) => {
    const [hoveredId, setHoveredId] = useState<PersonalityType | null>(null);

    const handleClick = useCallback(
        (type: PersonalityType) => {
            if (type !== current) {
                onChange(type);
            }
        },
        [current, onChange],
    );

    return (
        <div
            className="sprite-personality-switcher"
            role="radiogroup"
            aria-label="选择助手人格"
            style={{
                display: 'flex',
                gap: 10,
                padding: '8px 10px',
                borderRadius: 20,
                background: 'rgba(250, 249, 247, 0.78)',
                backdropFilter: 'blur(20px)',
                WebkitBackdropFilter: 'blur(20px)',
                boxShadow: '0 2px 8px rgba(26, 26, 30, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.5)',
            }}
        >
            {PERSONALITIES.map((personality: Personality) => {
                const isActive = personality.id === current;
                const isHovered = personality.id === hoveredId;
                const liftOffset = isActive ? -2 : isHovered ? -1 : 0;

                return (
                    <button
                        key={personality.id}
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        aria-label={personality.name}
                        title={`${personality.name}：${personality.tagline}`}
                        onClick={() => handleClick(personality.id)}
                        onMouseEnter={() => setHoveredId(personality.id)}
                        onMouseLeave={() => setHoveredId(null)}
                        style={{
                            position: 'relative',
                            width: 34,
                            height: 34,
                            borderRadius: 18,
                            border: isActive
                                ? '3px solid #4A6FA5'
                                : '3px solid transparent',
                            background: `linear-gradient(135deg, ${personality.avatarColor.from}, ${personality.avatarColor.to})`,
                            transform: `translateY(${liftOffset}px)`,
                            transition:
                                'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), border-color 200ms cubic-bezier(0.22, 1, 0.36, 1)',
                            boxShadow: isActive
                                ? '0 4px 12px rgba(74, 111, 165, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.3)'
                                : '0 2px 6px rgba(26, 26, 30, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.2)',
                            cursor: 'pointer',
                            padding: 0,
                            opacity: isActive ? 1 : isHovered ? 0.92 : 0.78,
                        }}
                    >
                        {isActive && (
                            <span
                                style={{
                                    position: 'absolute',
                                    bottom: -3,
                                    right: -3,
                                    width: 14,
                                    height: 14,
                                    borderRadius: 7,
                                    background: '#4A6FA5',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    boxShadow: '0 1px 3px rgba(26, 26, 30, 0.15)',
                                }}
                            >
                                <Check size={9} strokeWidth={3} color="#FAF9F7" />
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
};

export default PersonalitySwitcher;

/** 获取当前人格的展示信息（供外部组件复用） */
export { getPersonality };
