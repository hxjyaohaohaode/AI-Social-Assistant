import React from 'react';
import { Row, Col, Card, Tag, Spin, Empty } from 'antd';
import { PlayCircleOutlined } from '@ant-design/icons';
import type { Asset } from '@/services/assets';

interface AssetGridProps {
  data: Asset[];
  loading: boolean;
  onClick?: (asset: Asset) => void;
}

const AssetGrid: React.FC<AssetGridProps> = ({ data, loading, onClick }) => {
  if (loading) {
    return <div style={{ textAlign: 'center', padding: 60 }}><Spin size="large" /></div>;
  }

  if (data.length === 0) {
    return <Empty description="暂无素材" />;
  }

  return (
    <Row gutter={[12, 12]}>
      {data.map((asset) => (
        <Col xs={12} sm={8} md={6} lg={4} key={asset.id}>
          <Card
            hoverable
            size="small"
            onClick={() => onClick?.(asset)}
            cover={
              <div style={{ position: 'relative', height: 140, overflow: 'hidden', background: 'var(--card-bg)' }}>
                <img
                  src={asset.thumbnailUrl || asset.url}
                  alt={asset.fileName}
                  loading="lazy"
                  decoding="async"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                {asset.fileType === 'video' && (
                  <PlayCircleOutlined
                    style={{
                      position: 'absolute',
                      top: '50%',
                      left: '50%',
                      transform: 'translate(-50%, -50%)',
                      fontSize: 32,
                      color: 'rgba(255,255,255,0.8)',
                    }}
                  />
                )}
              </div>
            }
          >
            <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12 }}>
              {asset.fileName}
            </div>
            <div style={{ marginTop: 4 }}>
              {asset.tags?.slice(0, 2).map((tag) => (
                <Tag key={tag} style={{ fontSize: 10 }}>{tag}</Tag>
              ))}
            </div>
          </Card>
        </Col>
      ))}
    </Row>
  );
};

export default AssetGrid;
