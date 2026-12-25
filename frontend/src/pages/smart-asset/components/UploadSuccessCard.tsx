/**
 * 智能素材库上传页 — 上传完成入口卡片。
 *
 * 设计意图：
 *   1. 深化层信息：上传成功后引导用户前往素材市场或语义化创作
 *   2. 柔和的成功色（青绿 #3D7A6E 半透明）传递正反馈
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Button, Card, Space, Typography } from 'antd';
import Icon from '@/components/Icon';

const { Text, Paragraph } = Typography;

/** UploadSuccessCard 组件 Props */
export interface UploadSuccessCardProps {
    /** 成功上传的素材数量 */
    successCount: number;
    /** 跳转到素材市场 */
    onGoToAssets: () => void;
    /** 跳转到语义化创作 */
    onGoToCreate: () => void;
}

/** 上传完成入口卡片组件 */
const UploadSuccessCard: React.FC<UploadSuccessCardProps> = ({
    successCount,
    onGoToAssets,
    onGoToCreate,
}) => {
    if (successCount === 0) return null;

    return (
        <Card
            style={{
                background: 'rgba(61, 122, 110, 0.08)',
                borderRadius: 16,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
            }}
        >
            <Space>
                <Icon name="Success" size={24} color="#3D7A6E" />
                <div>
                    <Text strong>已成功上传 {successCount} 个素材</Text>
                    <Paragraph style={{ margin: 0, fontSize: 12, color: 'var(--text-tertiary)' }}>
                        可前往素材市场查看，或继续上传更多素材
                    </Paragraph>
                </div>
            </Space>
            <div style={{ marginTop: 12 }}>
                <Space>
                    <Button
                        type="primary"
                        onClick={onGoToAssets}
                        icon={React.createElement(Icon, { name: 'Image' })}
                    >
                        前往素材市场
                    </Button>
                    <Button
                        onClick={onGoToCreate}
                        icon={React.createElement(Icon, { name: 'Sparkles' })}
                    >
                        语义化创作
                    </Button>
                </Space>
            </div>
        </Card>
    );
};

export default UploadSuccessCard;
