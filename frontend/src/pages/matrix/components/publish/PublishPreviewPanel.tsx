import React from 'react';
import { Card, Tag, Space, Empty, Typography, Tabs } from 'antd';
import { CheckCircleOutlined, WarningOutlined } from '@ant-design/icons';
import type { Content } from '@/types/content';
import type { PlatformAccount } from '@/types/account';
import TypeWriter from '@/components/TypeWriter';
import { platformLabels, platformColors, getContentTypeIcon, contentTypeLabel } from './constants';
import {
  DouyinPreview,
  XiaohongshuPreview,
  WechatChannelPreview,
  BilibiliPreview,
} from './PlatformPreviews';

const { Text, Paragraph } = Typography;

interface PublishPreviewPanelProps {
  selectedContent: Content | null;
  selectedAccounts: PlatformAccount[];
}

/**
 * 发布预览面板（右栏）。
 *
 * Task 16.4: 新增平台专属预览 Tab（抖音 9:16/小红书 9 图/视频号/B站 16:9）
 *
 * 设计规范合规：
 * - 单职责子组件，主文件 ≤300 行
 * - 渐进式浏览：未选内容时显示 Empty 占位，选择后展示预览
 * - 无边框设计：平台预览使用背景色差异和留白定义边界
 * - 平台预览实现已抽离到 PlatformPreviews.tsx
 */
const PublishPreviewPanel: React.FC<PublishPreviewPanelProps> = ({
  selectedContent,
  selectedAccounts,
}) => {
  const platformTabs = [
    { key: 'douyin', label: '抖音', children: selectedContent ? <DouyinPreview content={selectedContent} /> : null },
    { key: 'xiaohongshu', label: '小红书', children: selectedContent ? <XiaohongshuPreview content={selectedContent} /> : null },
    { key: 'wechat_channel', label: '视频号', children: selectedContent ? <WechatChannelPreview content={selectedContent} /> : null },
    { key: 'bilibili', label: 'B站', children: selectedContent ? <BilibiliPreview content={selectedContent} /> : null },
  ];

  return (
    <Card title={<TypeWriter text="发布预览" speed={50} delay={100} />} style={{ marginBottom: 16 }}>
      {selectedContent ? (
        <div>
          {/* 内容基本信息 */}
          <div style={{ marginBottom: 12 }}>
            <Space size={6} style={{ marginBottom: 4 }}>
              {getContentTypeIcon(selectedContent.contentType)}
              <Tag>{contentTypeLabel(selectedContent.contentType)}</Tag>
              {selectedContent.body && (
                <Text type="secondary" style={{ fontSize: 12 }}>{selectedContent.body.length} 字</Text>
              )}
            </Space>
            <Paragraph strong style={{ margin: '4px 0' }}>{selectedContent.title}</Paragraph>
          </div>

          {/* Task 16.4: 平台专属预览 Tab */}
          <Tabs
            defaultActiveKey="douyin"
            size="small"
            items={platformTabs}
            style={{ marginTop: 8 }}
          />
        </div>
      ) : (
        <Empty description="选择内容后显示预览" image={Empty.PRESENTED_IMAGE_SIMPLE} style={{ margin: '20px 0' }} />
      )}

      {/* 选中账号状态列表 */}
      {selectedAccounts.length > 0 && (
        <div style={{ borderTop: '1px solid var(--border-color, #f0f0f0)', paddingTop: 12, marginTop: 12 }}>
          <Text type="secondary" style={{ fontSize: 12, marginBottom: 8, display: 'block' }}>
            目标账号（{selectedAccounts.length}）
          </Text>
          {selectedAccounts.map((acc) => (
            <div
              key={acc.id}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 0' }}
            >
              <Space size={6}>
                <Tag
                  color={platformColors[acc.platform] || '#4A6FA5'}
                  style={{ marginRight: 0, fontSize: 10, lineHeight: '16px', padding: '0 4px' }}
                >
                  {platformLabels[acc.platform] || acc.platform}
                </Tag>
                <Text style={{ fontSize: 13 }}>{acc.displayName || acc.platformUsername || acc.id}</Text>
              </Space>
              {acc.accountStatus === 'active' ? (
                <Tag color="green" style={{ fontSize: 10, lineHeight: '16px', padding: '0 4px' }}>
                  <CheckCircleOutlined /> 在线
                </Tag>
              ) : (
                <Tag color="orange" style={{ fontSize: 10, lineHeight: '16px', padding: '0 4px' }}>
                  <WarningOutlined /> {acc.accountStatus || '未知'}
                </Tag>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
};

export default PublishPreviewPanel;
