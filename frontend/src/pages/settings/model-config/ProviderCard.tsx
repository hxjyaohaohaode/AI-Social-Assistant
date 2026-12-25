import React from 'react';
import { Tag, Switch, Button, Tooltip, Popconfirm, App } from 'antd';
import {
    EditOutlined,
    ApiOutlined,
    DeleteOutlined,
    RobotOutlined,
    VideoCameraOutlined,
    PictureOutlined,
    ThunderboltOutlined,
    GlobalOutlined,
    EyeOutlined,
} from '@ant-design/icons';
import type { Provider, ModelCapability, ProviderStatus } from '@/services/model-config';

/**
 * Provider 管理卡片
 *
 * 设计依据：
 * - 极简扁平质感（规范 4.6）：无边框、圆角 8px、1px 透明边框
 * - 微交互：悬停 translateY -2px + 阴影加深（规范 6.3）
 * - Spring 动画：cubic-bezier(0.34, 1.56, 0.64, 1)（规范 6.2）
 * - 高质量 SVG 图标（规范 5.2），禁止 Emoji
 */

const PROVIDER_ICON_MAP: Record<string, React.ReactNode> = {
    robot: React.createElement(RobotOutlined),
    'video-camera': React.createElement(VideoCameraOutlined),
    picture: React.createElement(PictureOutlined),
    thunderbolt: React.createElement(ThunderboltOutlined),
    global: React.createElement(GlobalOutlined),
    eye: React.createElement(EyeOutlined),
};

const CAPABILITY_LABEL: Record<ModelCapability, string> = {
    chat: '对话',
    stream: '流式',
    vision: '视觉',
    'image-gen': '绘图',
    'video-gen': '视频',
    tts: 'TTS',
    asr: 'ASR',
};

const STATUS_LABEL: Record<ProviderStatus, string> = {
    active: '稳定',
    deprecated: '将弃用',
    beta: '内测',
};

export interface ProviderCardProps {
    provider: Provider;
    onEdit?: (provider: Provider) => void;
    onTest?: (provider: Provider) => void;
    onToggle?: (provider: Provider, enabled: boolean) => void;
    onDelete?: (provider: Provider) => void;
}

const ProviderCard: React.FC<ProviderCardProps> = ({
    provider,
    onEdit,
    onTest,
    onToggle,
    onDelete,
}) => {
    const { message } = App.useApp();

    const handleToggle = (checked: boolean) => {
        onToggle?.(provider, checked);
        message.info(`${provider.name} 已${checked ? '启用' : '禁用'}`);
    };

    const formatPrice = (input: number, output: number): string => {
        if (input === 0 && output === 0) return '按次计费';
        return `¥${input.toFixed(3)} / ¥${output.toFixed(3)}`;
    };

    return (
        <div className="mc-provider" role="group" aria-label={`${provider.name} 配置卡片`}>
            <div className="mc-provider__head">
                <div className="mc-provider__icon" aria-hidden="true">
                    {PROVIDER_ICON_MAP[provider.icon] || React.createElement(ApiOutlined)}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <h4 className="mc-provider__name">{provider.name}</h4>
                        <Switch
                            size="small"
                            checked={provider.isEnabled}
                            onChange={handleToggle}
                            aria-label={`${provider.name} 启用状态`}
                        />
                    </div>
                    <p className="mc-provider__desc">{provider.description}</p>
                </div>
            </div>

            <div className="mc-provider__models">
                {provider.models.map((model) => (
                    <div key={model.id} className="mc-model-row">
                        <span className="mc-model-row__name">{model.name}</span>
                        <Tag className={`mc-badge mc-badge--${model.status}`}>
                            {STATUS_LABEL[model.status]}
                        </Tag>
                        <span className="mc-model-row__price">
                            {formatPrice(model.priceInput, model.priceOutput)}
                        </span>
                    </div>
                ))}
            </div>

            <div className="mc-caps">
                {Array.from(
                    new Set(provider.models.flatMap((m) => m.capabilities)),
                ).map((cap) => (
                    <span key={cap} className="mc-cap">
                        {CAPABILITY_LABEL[cap]}
                    </span>
                ))}
                <span className="mc-cap" aria-label="每分钟请求限制">
                    {provider.models[0]?.rpm || 0} RPM
                </span>
            </div>

            <div className="mc-provider__actions">
                <Tooltip title="编辑配置">
                    <Button
                        size="small"
                        type="text"
                        icon={React.createElement(EditOutlined)}
                        onClick={() => onEdit?.(provider)}
                        aria-label="编辑"
                    />
                </Tooltip>
                <Tooltip title="测试连通性">
                    <Button
                        size="small"
                        type="text"
                        icon={React.createElement(ApiOutlined)}
                        onClick={() => onTest?.(provider)}
                        aria-label="测试连通性"
                    />
                </Tooltip>
                <Popconfirm
                    title="确认删除该 Provider？"
                    description="删除后无法恢复"
                    okText="删除"
                    cancelText="取消"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => onDelete?.(provider)}
                >
                    <Tooltip title="删除">
                        <Button
                            size="small"
                            type="text"
                            danger
                            icon={React.createElement(DeleteOutlined)}
                            aria-label="删除"
                        />
                    </Tooltip>
                </Popconfirm>
            </div>
        </div>
    );
};

export default ProviderCard;
