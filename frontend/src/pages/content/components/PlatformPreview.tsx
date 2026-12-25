import React, { useState } from 'react';
import { Card, Segmented, Typography, Tag } from 'antd';
import type { Content } from '@/types/content';

const { Paragraph } = Typography;

interface PlatformPreviewProps {
  content: Content;
}

const platformLabels: Record<string, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
};

const PlatformPreview: React.FC<PlatformPreviewProps> = ({ content }) => {
  const platform = content.platform || 'douyin';
  const [activePlatform] = useState(platform);

  const getPreviewStyle = (platform: string): React.CSSProperties => {
    switch (platform) {
      case 'douyin':
        return { maxWidth: 280, background: 'var(--preview-douyin-bg)', color: 'var(--preview-douyin-text)', borderRadius: 8, padding: 16, minHeight: 400 };
      case 'xiaohongshu':
        return { maxWidth: 320, background: 'var(--preview-xhs-bg)', color: 'var(--preview-xhs-text)', borderRadius: 8, padding: 16, minHeight: 400, border: '1px solid var(--preview-xhs-border)' };
      case 'wechat_channel':
        return { maxWidth: 320, background: 'var(--preview-xhs-bg)', color: 'var(--preview-xhs-text)', borderRadius: 8, padding: 16, minHeight: 400, border: '1px solid var(--preview-xhs-border)' };
      default:
        return { maxWidth: 320, background: 'var(--preview-xhs-bg)', color: 'var(--preview-xhs-text)', borderRadius: 8, padding: 16, minHeight: 400 };
    }
  };

  return (
    <div>
      <Segmented
        options={[{ value: platform, label: platformLabels[platform] || platform }]}
        value={activePlatform}
        style={{ marginBottom: 16 }}
      />
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <Card size="small" style={getPreviewStyle(activePlatform)}>
          {typeof content.metadata?.coverUrl === 'string' && content.metadata.coverUrl && (
            <img src={content.metadata.coverUrl as string} alt="" loading="lazy" decoding="async" style={{ width: '100%', borderRadius: 6, marginBottom: 8 }} />
          )}
          <Paragraph strong style={{ color: 'inherit', marginBottom: 4 }}>{content.title}</Paragraph>
          <Paragraph ellipsis={{ rows: 4 }} style={{ color: 'inherit', fontSize: 13, opacity: 0.8 }}>
            {content.body}
          </Paragraph>
          <div style={{ marginTop: 8 }}>
            {content.hashtags?.map((tag) => (
              <Tag key={tag} style={{ marginBottom: 4 }}>#{tag}</Tag>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
};

export default PlatformPreview;
