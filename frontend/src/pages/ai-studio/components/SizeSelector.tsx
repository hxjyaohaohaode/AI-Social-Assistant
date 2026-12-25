import React from 'react';
import { Card, Row, Col, Typography } from 'antd';
import { CheckOutlined } from '@ant-design/icons';

const { Text } = Typography;

interface SizeSelectorProps {
  value?: string;
  onChange?: (value: string) => void;
}

const sizes = [
  { key: '1080*1920', label: '抖音', ratio: '9:16', desc: '1080×1920' },
  { key: '1242*1660', label: '小红书', ratio: '3:4', desc: '1242×1660' },
  { key: '1080*1440', label: '小红书(备)', ratio: '3:4', desc: '1080×1440' },
  { key: '1920*1080', label: '横版', ratio: '16:9', desc: '1920×1080' },
  { key: '1080*1080', label: '方形', ratio: '1:1', desc: '1080×1080' },
];

const SizeSelector: React.FC<SizeSelectorProps> = ({ value, onChange }) => {
  return (
    <div>
      <Text strong style={{ marginBottom: 8, display: 'block' }}>尺寸选择</Text>
      <Row gutter={[8, 8]}>
        {sizes.map((s) => (
          <Col key={s.key}>
            <Card
              size="small"
              hoverable
              onClick={() => onChange?.(s.key)}
              style={{
                cursor: 'pointer',
                width: 100,
                textAlign: 'center',
                border: value === s.key ? '2px solid var(--primary-color)' : '1px solid var(--border-color)',
                position: 'relative',
              }}
              styles={{ body: { padding: '8px 4px' } }}
            >
              {value === s.key && (
                <CheckOutlined style={{ position: 'absolute', top: 4, right: 4, color: 'var(--primary-color)', fontSize: 12 }} />
              )}
              <Text strong style={{ fontSize: 13 }}>{s.label}</Text>
              <br />
              <Text type="secondary" style={{ fontSize: 11 }}>{s.ratio}</Text>
              <br />
              <Text type="secondary" style={{ fontSize: 10 }}>{s.desc}</Text>
            </Card>
          </Col>
        ))}
      </Row>
    </div>
  );
};

export default SizeSelector;
