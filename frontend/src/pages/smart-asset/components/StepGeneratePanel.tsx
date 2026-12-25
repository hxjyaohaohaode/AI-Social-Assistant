/**
 * 智能素材库语义化创作 — AI 生成方案卡片。
 *
 * 设计意图：
 *   1. 展开层信息：模型选择 / 控制方式 / 确认生成
 *   2. 主操作按钮使用主色微渐变（第二章 2.4 静态微渐变规范）
 *   3. 玻璃质感容器（第四章 4.2）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Button, Card, Col, Row, Select, Typography } from 'antd';
import Icon from '@/components/Icon';

const { Text } = Typography;

/** AI 推荐方案模型选项 */
const MODEL_OPTIONS = [
    { label: 'Seedream（图片，质量优先）', value: 'seedream' },
    { label: 'Kling（视频，运动流畅）', value: 'kling' },
    { label: 'DeepSeek（文案，逻辑严密）', value: 'deepseek' },
];

/** 控制方式选项 */
const CONTROL_OPTIONS = [
    { label: '文生图（text2image）', value: 'text2image' },
    { label: '图生图（image2image）', value: 'image2image' },
    { label: 'ControlNet（精确控制）', value: 'controlnet' },
];

/** StepGeneratePanel 组件 Props */
export interface StepGeneratePanelProps {
    /** 当前选中的模型 */
    model: string;
    /** 模型变更回调 */
    onModelChange: (model: string) => void;
    /** 当前选中的控制方式 */
    controlMode: string;
    /** 控制方式变更回调 */
    onControlModeChange: (mode: string) => void;
    /** 是否正在生成 */
    generating: boolean;
    /** 已选中的素材数量（为 0 时禁用生成按钮） */
    selectedCount: number;
    /** 确认生成回调 */
    onGenerate: () => void;
}

/** AI 生成方案卡片组件 */
const StepGeneratePanel: React.FC<StepGeneratePanelProps> = ({
    model,
    onModelChange,
    controlMode,
    onControlModeChange,
    generating,
    selectedCount,
    onGenerate,
}) => {
    return (
        <Card
            title={
                <span>
                    <Icon name="Sparkles" size={16} color="#D4A574" /> AI 生成方案
                </span>
            }
            style={{
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(12px)',
                borderRadius: 16,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
            }}
        >
            <Row gutter={[16, 12]}>
                <Col xs={24} sm={12}>
                    <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>
                        AI 模型
                    </Text>
                    <Select value={model} onChange={onModelChange} options={MODEL_OPTIONS} style={{ width: '100%' }} />
                </Col>
                <Col xs={24} sm={12}>
                    <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>
                        控制方式
                    </Text>
                    <Select value={controlMode} onChange={onControlModeChange} options={CONTROL_OPTIONS} style={{ width: '100%' }} />
                </Col>
            </Row>
            <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end' }}>
                <Button
                    type="primary"
                    size="large"
                    icon={<Icon name="Sparkles" size={16} color="#FAF9F7" />}
                    onClick={onGenerate}
                    loading={generating}
                    disabled={selectedCount === 0}
                    style={{
                        borderRadius: 10,
                        background: 'linear-gradient(135deg, #5B7FB5 0%, #4A6FA5 100%)',
                        border: 'none',
                    }}
                >
                    确认生成
                </Button>
            </div>
        </Card>
    );
};

export default StepGeneratePanel;
