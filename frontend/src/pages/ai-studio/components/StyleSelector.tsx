import React from 'react';
import { Row, Col, Typography, Tag } from 'antd';
import { CheckOutlined, CameraOutlined, StarOutlined, HighlightOutlined, CrownOutlined, FormatPainterOutlined, ThunderboltOutlined, ExperimentOutlined, BorderOutlined, BgColorsOutlined, AppstoreOutlined } from '@ant-design/icons';

const { Text } = Typography;

interface StyleSelectorProps {
  value?: string;
  onChange?: (value: string) => void;
}

const styles = [
  { key: 'realistic', label: '写实', icon: CameraOutlined, color: '#4A90D9' },
  { key: 'anime', label: '二次元', icon: StarOutlined, color: '#FF6B9D' },
  { key: 'illustration', label: '插画', icon: HighlightOutlined, color: '#50C878' },
  { key: '3d', label: '3D渲染', icon: CrownOutlined, color: '#9B59B6' },
  { key: 'watercolor', label: '水彩', icon: FormatPainterOutlined, color: '#5DADE2' },
  { key: 'cyberpunk', label: '赛博朋克', icon: ThunderboltOutlined, color: '#00D4FF' },
  { key: 'oil_painting', label: '油画', icon: ExperimentOutlined, color: '#E67E22' },
  { key: 'pixel_art', label: '像素风', icon: BorderOutlined, color: '#2ECC71' },
  { key: 'chinese_ink', label: '国风水墨', icon: BgColorsOutlined, color: '#C0392B' },
  { key: 'flat_design', label: '扁平化', icon: AppstoreOutlined, color: '#F39C12' },
];

const StyleSelector: React.FC<StyleSelectorProps> = ({ value, onChange }) => {
  return (
    <div>
      <Text strong style={{ marginBottom: 8, display: 'block' }}>风格选择</Text>
      <Row gutter={[8, 8]}>
        {styles.map((s) => (
          <Col key={s.key}>
            <Tag
              style={{
                cursor: 'pointer',
                padding: '6px 12px',
                borderRadius: 8,
                fontSize: 13,
                border: value === s.key ? `2px solid ${s.color}` : '1px solid var(--border-color)',
                background: value === s.key ? `${s.color}15` : undefined,
                position: 'relative',
              }}
              onClick={() => onChange?.(s.key)}
            >
              {value === s.key && <CheckOutlined style={{ marginRight: 4, color: s.color }} />}
              {React.createElement(s.icon, { style: { marginRight: 4 } })}
              {s.label}
            </Tag>
          </Col>
        ))}
      </Row>
    </div>
  );
};

export default StyleSelector;
