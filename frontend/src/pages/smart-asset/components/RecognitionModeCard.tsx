/**
 * 智能素材库上传页 — AI 识别模式选择卡片。
 *
 * 设计意图：
 *   1. 展开层信息：上传后可通过 AI 自动生成 11 维标签
 *   2. 玻璃质感容器 + 无边框设计（第七章 7.1）
 *   3. Segmented 控件依据后端 RECOGNITION_MODE_LABELS 渲染
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Card, Segmented, Typography } from 'antd';
import { RECOGNITION_MODE_LABELS, type RecognitionMode } from '@/services/smart-asset';

const { Title, Paragraph } = Typography;

/** RecognitionModeCard 组件 Props */
export interface RecognitionModeCardProps {
    /** 当前选中的识别模式 */
    value: RecognitionMode;
    /** 模式变更回调 */
    onChange: (mode: RecognitionMode) => void;
}

/** AI 识别模式选择卡片组件 */
const RecognitionModeCard: React.FC<RecognitionModeCardProps> = ({ value, onChange }) => {
    return (
        <Card
            style={{
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(12px)',
                borderRadius: 16,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                marginBottom: 24,
            }}
        >
            <Title level={5} style={{ marginTop: 0, marginBottom: 12 }}>
                AI 识别模式
            </Title>
            <Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 12 }}>
                上传后可通过 AI 自动生成 11 维标签（人物/场景/动作/情绪/风格等）。模式可在上传后单独触发。
            </Paragraph>
            <Segmented
                value={value}
                onChange={(val) => onChange(val as RecognitionMode)}
                options={(Object.keys(RECOGNITION_MODE_LABELS) as RecognitionMode[]).map((mode) => ({
                    label: RECOGNITION_MODE_LABELS[mode],
                    value: mode,
                }))}
                block
            />
        </Card>
    );
};

export default RecognitionModeCard;
