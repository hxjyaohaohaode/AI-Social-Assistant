import React from 'react';
import { Card, Select, Radio, Divider, Tag } from 'antd';
import { AudioOutlined, BgColorsOutlined } from '@ant-design/icons';
import { STYLE_OPTIONS, TTS_VOICES, PLATFORM_OPTIONS } from './constants';

interface StyleConfigPanelProps {
  style: string;
  setStyle: (v: string) => void;
  ttsVoice: string;
  setTtsVoice: (v: string) => void;
  platform: string;
  loading: boolean;
}

/**
 * 中栏：风格配置面板。
 *
 * 从 video-studio.tsx 提取，承担"视频风格 + TTS 音色 + 平台参数展示"的独立职责。
 * 设计规范合规：单职责子组件，主文件 ≤300 行。
 */
const StyleConfigPanel: React.FC<StyleConfigPanelProps> = ({
  style, setStyle, ttsVoice, setTtsVoice, platform, loading,
}) => {
  const platformCfg = PLATFORM_OPTIONS.find((p) => p.value === platform);

  return (
    <Card title={<span><AudioOutlined style={{ marginRight: 6 }} />风格配置</span>} style={{ height: '100%' }}>
      <div style={{ marginBottom: 20 }}>
        <div style={{ marginBottom: 8, fontWeight: 500, fontSize: 13 }}><BgColorsOutlined style={{ marginRight: 4 }} />视频风格</div>
        <Radio.Group
          value={style}
          onChange={(e) => setStyle(e.target.value)}
          disabled={loading}
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          {STYLE_OPTIONS.map((s) => (
            <Radio key={s.value} value={s.value}>
              <span style={{ fontWeight: 500 }}>{s.label}</span>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)', marginLeft: 8 }}>
                {s.desc}
              </span>
            </Radio>
          ))}
        </Radio.Group>
      </div>

      <Divider style={{ margin: '12px 0' }} />

      <div style={{ marginBottom: 20 }}>
        <div style={{ marginBottom: 8, fontWeight: 500, fontSize: 13 }}><AudioOutlined style={{ marginRight: 4 }} />TTS 语音音色</div>
        <Select
          value={ttsVoice}
          onChange={setTtsVoice}
          options={TTS_VOICES}
          style={{ width: '100%' }}
          disabled={loading}
        />
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
          使用 Microsoft Edge-TTS 免费在线语音合成
        </div>
      </div>

      <Divider style={{ margin: '12px 0' }} />

      {/* 平台信息 */}
      {platformCfg && (
        <Card size="small" style={{ background: 'var(--card-bg)' }}>
          <div style={{ fontWeight: 500, marginBottom: 8 }}>
            {platformCfg.icon} {platformCfg.label} 平台参数
          </div>
          <div style={{ fontSize: 13, lineHeight: 2 }}>
            <Tag>比例 {platformCfg.ratio}</Tag>
            <Tag>最大 {platformCfg.maxDuration}秒</Tag>
            <Tag>
              {platformCfg.value === 'douyin' ? 'API直连' :
                platformCfg.value === 'xiaohongshu' ? 'MCP + RPA' : '企业微信 + RPA'}
            </Tag>
          </div>
        </Card>
      )}
    </Card>
  );
};

export default StyleConfigPanel;
