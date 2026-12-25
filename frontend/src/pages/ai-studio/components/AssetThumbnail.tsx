import React from 'react';
import { SoundOutlined, VideoCameraOutlined } from '@ant-design/icons';
import type { Asset } from '@/services/assets';

/**
 * 素材缩略图渲染组件（AssetSelector 子组件）
 *
 * 设计意图：将不同类型素材（图片/视频/音频）的缩略图渲染逻辑从
 *   AssetSelector 中抽离，让主组件聚焦选择交互，缩略图样式独立维护。
 *
 * 设计规范合规：
 * - 无 Emoji 图标，使用 antd SVG 图标
 * - 浅色基底 + 半透明叠加，无纯硬色
 */
export type AssetThumbType = 'image' | 'video' | 'audio';

interface AssetThumbnailProps {
  asset: Asset;
  /** 缩略图类型，决定渲染方式（图片直接展示/视频叠加图标/音频占位） */
  type: AssetThumbType;
}

const AUDIO_BG_GRADIENT = 'linear-gradient(135deg, #F5F3EF 0%, #EAE7E2 100%)';

const AssetThumbnail: React.FC<AssetThumbnailProps> = ({ asset, type }) => {
  const thumbUrl = asset.thumbnailUrl || asset.url;

  if (type === 'audio') {
    return (
      <div
        style={{
          width: '100%',
          aspectRatio: '1 / 1',
          background: AUDIO_BG_GRADIENT,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#7A7A82',
          borderRadius: 8,
        }}
      >
        <SoundOutlined style={{ fontSize: 28 }} />
      </div>
    );
  }

  if (type === 'video') {
    return (
      <div style={{ position: 'relative', width: '100%', aspectRatio: '1 / 1', background: '#1A1A1E', borderRadius: 8, overflow: 'hidden' }}>
        <img
          src={thumbUrl}
          alt={asset.fileName}
          loading="lazy"
          decoding="async"
          style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.85 }}
        />
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#FAF9F7',
            pointerEvents: 'none',
          }}
        >
          <VideoCameraOutlined style={{ fontSize: 22, opacity: 0.9 }} />
        </div>
      </div>
    );
  }

  return (
    <img
      src={thumbUrl}
      alt={asset.fileName}
      loading="lazy"
      decoding="async"
      style={{ width: '100%', aspectRatio: '1 / 1', objectFit: 'cover', borderRadius: 8, background: '#F2F1ED' }}
    />
  );
};

export default AssetThumbnail;
