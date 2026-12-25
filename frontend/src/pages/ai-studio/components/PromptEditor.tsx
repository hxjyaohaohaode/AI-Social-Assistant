import React from 'react';
import { Input, Row, Col, Typography, Tag } from 'antd';
import { ShoppingOutlined, SmileOutlined, UserOutlined, CoffeeOutlined, AimOutlined, FormatPainterOutlined, HomeOutlined, BookOutlined, ReadOutlined, SwapOutlined, CompassOutlined, SkinOutlined } from '@ant-design/icons';

const { Text } = Typography;
const { TextArea } = Input;

interface PromptEditorProps {
  value?: string;
  onChange?: (value: string) => void;
  mode?: 'image' | 'video' | 'copywriting';
}

const imageTemplates = [
  { key: 'product', label: '产品展示', icon: ShoppingOutlined, prompt: '高端产品特写，柔和的影棚灯光，白色背景，专业商业摄影风格，细节清晰' },
  { key: 'lifestyle', label: '生活方式', icon: SmileOutlined, prompt: '自然光下的生活场景，温馨氛围，柔和色调，真实感' },
  { key: 'portrait', label: '人像写真', icon: UserOutlined, prompt: '专业人像摄影，自然光线，浅景深，皮肤质感细腻' },
  { key: 'food', label: '美食摄影', icon: CoffeeOutlined, prompt: '精致美食特写，暖色调，微距摄影，食材纹理清晰' },
  { key: 'scenery', label: '风景', icon: AimOutlined, prompt: '壮丽自然风光，黄金时刻光线，广角镜头，色彩饱和' },
  { key: 'poster', label: '海报设计', icon: FormatPainterOutlined, prompt: '创意海报设计，现代排版，鲜明配色，视觉冲击力' },
];

const videoTemplates = [
  { key: 'product', label: '产品展示', icon: ShoppingOutlined, prompt: '产品360度旋转展示，柔和灯光，白色背景，专业商业风格' },
  { key: 'lifestyle', label: '生活Vlog', icon: HomeOutlined, prompt: '日常生活场景，自然光线，温暖氛围，慢节奏' },
  { key: 'tutorial', label: '教程攻略', icon: BookOutlined, prompt: '分步骤演示操作过程，清晰特写，简洁明了' },
  { key: 'story', label: '故事叙事', icon: ReadOutlined, prompt: '以故事形式展开，有起承转合，引人入胜' },
  { key: 'transition', label: '转场特效', icon: SwapOutlined, prompt: '流畅的转场动画，画面自然过渡，视觉连贯' },
  { key: 'aerial', label: '航拍视角', icon: CompassOutlined, prompt: '高空俯瞰视角，缓慢推进，壮阔场景' },
  { key: 'food', label: '美食制作', icon: CoffeeOutlined, prompt: '美食制作过程特写，热气腾腾，食材新鲜' },
  { key: 'fashion', label: '时尚穿搭', icon: SkinOutlined, prompt: '时尚穿搭展示，走秀风格，自信姿态' },
];

const PromptEditor: React.FC<PromptEditorProps> = ({ value, onChange, mode = 'image' }) => {
  const templates = mode === 'video' ? videoTemplates : imageTemplates;

  return (
    <div>
      <div style={{ marginBottom: 4, fontWeight: 500, color: 'var(--text-color)' }}>
        提示词描述
        <Tag color="blue" style={{ marginLeft: 8, fontSize: 11 }}>支持中英文</Tag>
      </div>
      <TextArea
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        placeholder={mode === 'video'
          ? '描述你想要生成的视频内容，包括场景、动作、氛围、镜头运动等，越详细效果越好...'
          : '描述你想要生成的图片内容，包括主体、风格、光影、色彩、构图等，越详细效果越好...'}
        autoSize={{ minRows: 4, maxRows: 8 }}
        maxLength={2500}
        showCount
      />
      <div style={{ marginTop: 8 }}>
        <Text type="secondary" style={{ fontSize: 12 }}>快速模板：</Text>
      </div>
      <Row gutter={[8, 8]} style={{ marginTop: 4 }}>
        {templates.map((tpl) => (
          <Col key={tpl.key}>
            <Tag
              style={{ cursor: 'pointer', padding: '4px 10px', borderRadius: 6 }}
              color="default"
              onClick={() => onChange?.(tpl.prompt)}
            >
              {tpl.icon && React.createElement(tpl.icon, { style: { marginRight: 4 } })}
              {tpl.label}
            </Tag>
          </Col>
        ))}
      </Row>
    </div>
  );
};

export default PromptEditor;
