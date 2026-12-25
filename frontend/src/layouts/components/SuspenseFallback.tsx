import React from 'react';
import { Spin } from 'antd';

/**
 * 懒加载组件的 Suspense fallback（从 BasicLayout.tsx 抽离）
 *
 * 设计规范合规：
 * - 玻璃质感浮层（backdrop-filter blur(4px) + 半透明背景）
 * - 居中 Spin 加载指示
 * - 无障碍：aria-busy + aria-label
 *
 * 用于 CommandPalette / ShortcutHelp 等懒加载组件的 fallback。
 */
interface SuspenseFallbackProps {
    /** 加载提示文案，用于 aria-label */
    label: string;
}

const SuspenseFallback: React.FC<SuspenseFallbackProps> = ({ label }) => (
    <div
        style={{
            position: 'fixed',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(26, 26, 30, 0.12)',
            zIndex: 9998,
            backdropFilter: 'blur(4px)',
        }}
        aria-busy="true"
        aria-label={label}
    >
        <Spin size="large" />
    </div>
);

export default SuspenseFallback;
