/**
 * 风格选择器组件（任务3.2）
 *
 * 三段式控制：
 *   1. 创意度滑块（0=严谨 → 100=创意）
 *   2. 风格选择（抖音风/小红书风/视频号风/通用风/自定义）
 *   3. 平台多选（6 平台，默认选 3）
 *   4. "开始 AI 适配" 按钮
 *
 * 设计规范：
 *   - 浅色基底 + 无边框（规范 2.1 + 7.1）
 *   - Spring 动效（滑块过渡）
 *   - 平台标签柔和色（规范 2.5）
 */
import React from 'react';
import { Slider, Radio, Checkbox, Button, Space, Tooltip, App } from 'antd';
import Icon from '@/components/Icon';
import type { AdaptPlatform, AdaptStyle } from '@/services/content';
import { PLATFORM_METAS, STYLE_OPTIONS, DEFAULT_SELECTED_PLATFORMS, DEFAULT_CREATIVITY } from './constants';
import './index.less';

export interface StyleSelectorValue {
    creativity: number;
    style: AdaptStyle;
    platforms: AdaptPlatform[];
}

interface StyleSelectorProps {
    value: StyleSelectorValue;
    onChange: (next: StyleSelectorValue) => void;
    /** 是否正在调用 AI 适配 */
    loading?: boolean;
    /** 点击"开始 AI 适配"回调 */
    onAdapt: () => void;
    /** 内容是否已就绪（contentId 是否有效） */
    contentReady: boolean;
}

const StyleSelector: React.FC<StyleSelectorProps> = ({
    value,
    onChange,
    loading = false,
    onAdapt,
    contentReady,
}) => {
    const { message } = App.useApp();

    /** 创意度文案：根据数值返回语义标签 */
    const creativityLabel = (v: number): string => {
        if (v < 25) return '严谨';
        if (v < 50) return '偏严谨';
        if (v < 75) return '偏创意';
        return '创意';
    };

    const handleStartAdapt = () => {
        if (!contentReady) {
            message.warning('请先选择要适配的内容');
            return;
        }
        if (value.platforms.length === 0) {
            message.warning('请至少选择一个目标平台');
            return;
        }
        onAdapt();
    };

    return (
        <div className="style-selector">
            <div className="style-selector__header">
                <Icon name="Sparkles" size={18} />
                <span className="style-selector__title">AI 适配配置</span>
            </div>

            {/* 1. 创意度滑块 */}
            <div className="style-selector__section">
                <div className="style-selector__label">
                    <span>创意度</span>
                    <span className="style-selector__value-tag">{creativityLabel(value.creativity)} · {value.creativity}</span>
                </div>
                <Slider
                    min={0}
                    max={100}
                    value={value.creativity}
                    onChange={(v) => onChange({ ...value, creativity: v })}
                    tooltip={{ open: false }}
                    marks={{
                        0: { label: '严谨', style: { color: '#8E8D89', fontSize: 11 } },
                        50: { label: '平衡', style: { color: '#8E8D89', fontSize: 11 } },
                        100: { label: '创意', style: { color: '#8E8D89', fontSize: 11 } },
                    }}
                />
            </div>

            {/* 2. 风格选择 */}
            <div className="style-selector__section">
                <div className="style-selector__label">适配风格</div>
                <Radio.Group
                    value={value.style}
                    onChange={(e) => onChange({ ...value, style: e.target.value as AdaptStyle })}
                    className="style-selector__radio-group"
                >
                    <Space direction="vertical" size={8} style={{ width: '100%' }}>
                        {STYLE_OPTIONS.map((opt) => (
                            <Radio key={opt.value} value={opt.value} className="style-selector__radio">
                                <div className="style-selector__radio-content">
                                    <span className="style-selector__radio-label">{opt.label}</span>
                                    <span className="style-selector__radio-desc">{opt.description}</span>
                                </div>
                            </Radio>
                        ))}
                    </Space>
                </Radio.Group>
            </div>

            {/* 3. 平台多选 */}
            <div className="style-selector__section">
                <div className="style-selector__label">
                    <span>目标平台</span>
                    <span className="style-selector__value-tag">{value.platforms.length} / {PLATFORM_METAS.length}</span>
                </div>
                <Checkbox.Group
                    value={value.platforms}
                    onChange={(checked) => onChange({ ...value, platforms: checked as AdaptPlatform[] })}
                    className="style-selector__checkbox-group"
                >
                    <Space wrap size={[8, 8]}>
                        {PLATFORM_METAS.map((meta) => (
                            <Tooltip key={meta.value} title={`${meta.label} · 推荐尺寸 ${meta.size}`}>
                                <Checkbox value={meta.value} className="style-selector__checkbox">
                                    <span
                                        className="style-selector__platform-dot"
                                        style={{ background: meta.color }}
                                        aria-hidden="true"
                                    />
                                    {meta.label}
                                </Checkbox>
                            </Tooltip>
                        ))}
                    </Space>
                </Checkbox.Group>
            </div>

            {/* 4. 开始适配按钮 */}
            <div className="style-selector__footer">
                <Button
                    type="primary"
                    size="large"
                    block
                    loading={loading}
                    icon={<Icon name="Sparkles" size={16} />}
                    onClick={handleStartAdapt}
                    disabled={!contentReady || value.platforms.length === 0}
                >
                    {loading ? 'AI 适配中…' : '开始 AI 适配'}
                </Button>
                {!contentReady && (
                    <div className="style-selector__hint">
                        <Icon name="Info" size={12} />
                        <span>请先在左侧选择要适配的内容</span>
                    </div>
                )}
            </div>
        </div>
    );
};

/** 默认值 */
export const DEFAULT_STYLE_SELECTOR_VALUE: StyleSelectorValue = {
    creativity: DEFAULT_CREATIVITY,
    style: 'general',
    platforms: DEFAULT_SELECTED_PLATFORMS,
};

export default StyleSelector;
