import React from 'react';
import { Card, Select, Slider, Input, Switch, Radio, Tag, Tooltip } from 'antd';
import {
  FileTextOutlined, AimOutlined, BulbOutlined, MobileOutlined,
  ClockCircleOutlined, PlaySquareOutlined, SoundOutlined, InboxOutlined,
} from '@ant-design/icons';
import { PLATFORM_OPTIONS, DURATION_OPTIONS } from './constants';

const { TextArea } = Input;

interface ContentInputPanelProps {
  topic: string;
  setTopic: (v: string) => void;
  platform: string;
  setPlatform: (v: string) => void;
  targetDuration: number;
  setTargetDuration: (v: number) => void;
  nScenes: number;
  setNScenes: (v: number) => void;
  enableBgm: boolean;
  setEnableBgm: (v: boolean) => void;
  variantCount: number;
  setVariantCount: (v: number) => void;
  loading: boolean;
}

/**
 * 左栏：内容输入面板。
 *
 * 从 video-studio.tsx 提取，承担"主题输入 + 平台/时长/分镜/音乐/数量配置"的独立职责。
 * 设计规范合规：单职责子组件，主文件 ≤300 行。
 */
const ContentInputPanel: React.FC<ContentInputPanelProps> = ({
  topic, setTopic, platform, setPlatform,
  targetDuration, setTargetDuration, nScenes, setNScenes,
  enableBgm, setEnableBgm, variantCount, setVariantCount, loading,
}) => {
  return (
    <Card title={<span><FileTextOutlined style={{ marginRight: 6 }} />内容输入</span>} style={{ height: '100%' }}>
      <div style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 4, fontWeight: 500, fontSize: 13 }}>
          <AimOutlined style={{ marginRight: 4 }} />视频主题 <span style={{ color: '#E85D5D' }}>*</span>
        </div>
        <TextArea
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="输入你想创作的视频主题，例如：如何高效管理团队、AI 在营销中的应用、产品发布会亮点..."
          rows={4}
          maxLength={500}
          showCount
          disabled={loading}
        />
        <Tooltip title="输入一个主题，AI 将自动创作文案、规划分镜并生成视频">
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            <BulbOutlined style={{ marginRight: 4 }} />描述越详细，AI 创作效果越好
          </span>
        </Tooltip>
      </div>

      <div style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 4, fontWeight: 500, fontSize: 13 }}><MobileOutlined style={{ marginRight: 4 }} />目标平台</div>
        <Select
          value={platform}
          onChange={setPlatform}
          options={PLATFORM_OPTIONS.map((p) => ({
            value: p.value,
            label: <span>{p.icon} {p.label} <Tag style={{ marginLeft: 8 }}>{p.ratio}</Tag></span>,
          }))}
          style={{ width: '100%' }}
          disabled={loading}
        />
      </div>

      <div style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 4, fontWeight: 500, fontSize: 13 }}><ClockCircleOutlined style={{ marginRight: 4 }} />视频时长</div>
        <Select
          value={targetDuration}
          onChange={setTargetDuration}
          options={DURATION_OPTIONS}
          style={{ width: '100%' }}
          disabled={loading}
        />
      </div>

      <div style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 4, fontWeight: 500, fontSize: 13 }}>
          <PlaySquareOutlined style={{ marginRight: 4 }} />分镜数量: {nScenes}
        </div>
        <Slider
          min={3}
          max={15}
          value={nScenes}
          onChange={setNScenes}
          marks={{ 3: '3', 5: '5', 8: '8', 12: '12', 15: '15' }}
          disabled={loading}
        />
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          每个分镜约 {Math.ceil(targetDuration / nScenes)} 秒
        </span>
      </div>

      <div style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 500, fontSize: 13 }}><SoundOutlined style={{ marginRight: 4 }} />背景音乐</span>
          <Switch checked={enableBgm} onChange={setEnableBgm} disabled={loading} />
        </div>
      </div>

      <div style={{ marginBottom: 8 }}>
        <div style={{ fontWeight: 500, fontSize: 13, marginBottom: 4 }}><InboxOutlined style={{ marginRight: 4 }} />生成数量</div>
        <Radio.Group value={variantCount} onChange={(e) => setVariantCount(e.target.value)} disabled={loading}>
          <Radio.Button value={1}>1条</Radio.Button>
          <Radio.Button value={2}>2条</Radio.Button>
          <Radio.Button value={3}>3条</Radio.Button>
        </Radio.Group>
      </div>
    </Card>
  );
};

export default ContentInputPanel;
