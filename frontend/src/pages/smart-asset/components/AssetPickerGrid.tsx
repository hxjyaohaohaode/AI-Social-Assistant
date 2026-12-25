import React from 'react';
import { Row, Col, Empty, Tooltip } from 'antd';
import Icon from '@/components/Icon';
import { buildAssetUrl, type SmartAsset } from '@/services/smart-asset';

/**
 * 素材选择网格（FlexibleMode 子组件）
 *
 * 设计意图：将素材库网格渲染从 FlexibleMode 抽离，
 *   1. 让主组件聚焦参数配置与生成流程；
 *   2. 网格选中态、悬停反馈样式独立维护。
 *
 * 设计规范合规：
 * - Spring 动效：hover 浮起使用 var(--spring-medium)
 * - 选中态使用半透明色块，无纯硬色
 * - 无 Emoji 图标
 */
interface AssetPickerGridProps {
  assets: SmartAsset[];
  selectedAssetIds: string[];
  onToggle: (assetId: string) => void;
}

const AssetPickerGrid: React.FC<AssetPickerGridProps> = ({
  assets,
  selectedAssetIds,
  onToggle,
}) => {
  if (assets.length === 0) {
    return <Empty description="素材库为空" image={Empty.PRESENTED_IMAGE_SIMPLE} />;
  }

  return (
    <Row gutter={[8, 8]}>
      {assets.map((asset) => {
        const thumbUrl = buildAssetUrl(asset.thumbnailPath) || buildAssetUrl(asset.filePath);
        const isSelected = selectedAssetIds.includes(asset.id);
        return (
          <Col key={asset.id} span={8}>
            <Tooltip title={`点击${isSelected ? '取消' : '选择'}该素材`}>
              <div
                onClick={() => onToggle(asset.id)}
                style={{
                  position: 'relative',
                  aspectRatio: '1 / 1',
                  borderRadius: 8,
                  overflow: 'hidden',
                  cursor: 'pointer',
                  boxShadow: isSelected
                    ? '0 0 0 2px rgba(74, 111, 165, 0.6), 0 4px 8px rgba(74, 111, 165, 0.15)'
                    : '0 1px 2px rgba(26, 26, 30, 0.04)',
                  transition: 'transform 0.3s var(--spring-medium), box-shadow 0.3s var(--spring-medium)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.transform = 'scale(1.04)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = 'scale(1)';
                }}
              >
                {thumbUrl ? (
                  <img src={thumbUrl} alt={asset.id} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#E8E7E3' }}>
                    <Icon name={asset.type === 'image' ? 'Image' : 'Video'} size={20} color="#B5B4B0" />
                  </div>
                )}
                {isSelected && (
                  <div style={{ position: 'absolute', top: 4, right: 4, width: 18, height: 18, borderRadius: '50%', background: '#4A6FA5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="Check" size={10} color="#FAF9F7" />
                  </div>
                )}
              </div>
            </Tooltip>
          </Col>
        );
      })}
    </Row>
  );
};

export default AssetPickerGrid;
