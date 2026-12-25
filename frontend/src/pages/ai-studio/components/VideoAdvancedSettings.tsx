import React, { useEffect, useState, useMemo } from 'react';
import { Collapse, Select, InputNumber, Input, ColorPicker, Button, Tag, Space, Typography, Segmented, Tooltip } from 'antd';
import { SettingOutlined, FontSizeOutlined, SoundOutlined, SwapOutlined, PlayCircleOutlined, StarOutlined } from '@ant-design/icons';
import AssetSelector from './AssetSelector';
import { getAssets } from '@/services/assets';
import type { Asset } from '@/services/assets';
import type { SubtitleStyleParams } from '@/types/ai';
import {
  fpsOptions,
  resolutionOptions,
  transitionOptions,
  subtitlePositionOptions,
  subtitleFontOptions,
  type VideoAdvancedSettingsValue,
} from './videoAdvancedConstants';

// 兼容性 re-export：外部从本文件 import VideoAdvancedSettingsValue 的路径保持不变
export type { VideoAdvancedSettingsValue };

const { Text } = Typography;

interface VideoAdvancedSettingsProps {
  value: VideoAdvancedSettingsValue;
  onChange: (value: VideoAdvancedSettingsValue) => void;
  /** 是否为长视频（决定转场效果是否可用） */
  isLongVideo?: boolean;
}

/**
 * 视频高级参数配置面板（Task 13 SubTask 13.4）
 *
 * 设计意图：
 * - 折叠式面板，默认收起，避免首屏信息过载（渐进式浏览 8.1）
 * - 分辨率/帧率/比例：基础参数（与现有 mode/ratio 解耦）
 * - 字幕样式：字体/字号/颜色/位置/描边/背景
 * - BGM 库：从素材库 music 分类拉取，支持 AI 推荐配乐
 * - 转场效果：仅长视频分段间生效
 * - 片头片尾：可上传或从素材库选择
 *
 * 设计规范合规：
 * - 折叠面板符合渐进式浏览
 * - 无模板化布局，每个面板内独立组织
 * - 浅色配色 + 半透明色块
 */
const VideoAdvancedSettings: React.FC<VideoAdvancedSettingsProps> = ({
  value,
  onChange,
  isLongVideo = false,
}) => {
  const [bgmAssets, setBgmAssets] = useState<Asset[]>([]);

  // 拉取 BGM 素材列表（用于 Select 展示，AssetSelector 用于完整网格选择）
  useEffect(() => {
    let cancelled = false;
    const fetchBgm = async () => {
      try {
        const result = await getAssets({ page: 1, pageSize: 100, category: 'music' });
        if (cancelled) return;
        const data = result.data;
        setBgmAssets((data?.items ?? []) as Asset[]);
      } catch {
        // 静默忽略，不影响主流程
      }
    };
    fetchBgm();
    return () => {
      cancelled = true;
    };
  }, []);

  const updateValue = (patch: Partial<VideoAdvancedSettingsValue>) => {
    onChange({ ...value, ...patch });
  };

  const updateSubtitleStyle = (patch: Partial<SubtitleStyleParams>) => {
    onChange({ ...value, subtitleStyle: { ...value.subtitleStyle, ...patch } });
  };

  const selectedBgm = useMemo(
    () => bgmAssets.find((a) => a.id === value.bgmAssetId),
    [bgmAssets, value.bgmAssetId],
  );

  const collapseItems = [
    {
      key: 'basic',
      label: <span><SettingOutlined style={{ marginRight: 6 }} />基础参数（分辨率 / 帧率）</span>,
      children: (
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Text style={{ width: 80, color: 'var(--text-color)' }}>分辨率：</Text>
            <Segmented
              value={value.resolution || '1080p'}
              onChange={(v) => updateValue({ resolution: v as '720p' | '1080p' | '4k' })}
              options={resolutionOptions}
              size="small"
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Text style={{ width: 80, color: 'var(--text-color)' }}>帧率：</Text>
            <Select
              value={value.fps || 30}
              onChange={(v) => updateValue({ fps: v })}
              options={fpsOptions}
              size="small"
              style={{ minWidth: 180 }}
            />
          </div>
        </Space>
      ),
    },
    {
      key: 'subtitle',
      label: <span><FontSizeOutlined style={{ marginRight: 6 }} />字幕样式</span>,
      children: (
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Text style={{ width: 80, color: 'var(--text-color)' }}>字体：</Text>
            <Select
              value={value.subtitleStyle?.fontFamily || 'Noto Sans CJK SC'}
              onChange={(v) => updateSubtitleStyle({ fontFamily: v })}
              options={subtitleFontOptions}
              size="small"
              style={{ flex: 1, minWidth: 200 }}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Text style={{ width: 80, color: 'var(--text-color)' }}>字号：</Text>
            <InputNumber
              min={12}
              max={120}
              value={value.subtitleStyle?.fontSize || 36}
              onChange={(v) => updateSubtitleStyle({ fontSize: v ?? 36 })}
              size="small"
              addonAfter="px"
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Text style={{ width: 80, color: 'var(--text-color)' }}>位置：</Text>
            <Select
              value={value.subtitleStyle?.position || 'bottom'}
              onChange={(v) => updateSubtitleStyle({ position: v as SubtitleStyleParams['position'] })}
              options={subtitlePositionOptions}
              size="small"
              style={{ minWidth: 160 }}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Text style={{ color: 'var(--text-color)' }}>字体颜色：</Text>
              <ColorPicker
                value={value.subtitleStyle?.color || '#FAF9F7'}
                onChange={(c) => updateSubtitleStyle({ color: c.toHexString() })}
                size="small"
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Text style={{ color: 'var(--text-color)' }}>描边颜色：</Text>
              <ColorPicker
                value={value.subtitleStyle?.strokeColor || '#1A1A1E'}
                onChange={(c) => updateSubtitleStyle({ strokeColor: c.toHexString() })}
                size="small"
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Text style={{ color: 'var(--text-color)' }}>描边宽度：</Text>
              <InputNumber
                min={0}
                max={6}
                value={value.subtitleStyle?.strokeWidth ?? 1}
                onChange={(v) => updateSubtitleStyle({ strokeWidth: v ?? 0 })}
                size="small"
                addonAfter="px"
              />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Text style={{ width: 80, color: 'var(--text-color)' }}>背景色：</Text>
            <Input
              value={value.subtitleStyle?.backgroundColor || 'rgba(26, 26, 30, 0.5)'}
              onChange={(e) => updateSubtitleStyle({ backgroundColor: e.target.value })}
              size="small"
              placeholder="如 rgba(26, 26, 30, 0.5)"
              style={{ flex: 1 }}
            />
            <Tooltip title="背景色支持半透明 rgba 格式，符合不透明度规范（2.3）">
              <Text type="secondary" style={{ fontSize: 12 }}>?</Text>
            </Tooltip>
          </div>
        </Space>
      ),
    },
    {
      key: 'bgm',
      label: <span><SoundOutlined style={{ marginRight: 6 }} />背景音乐 (BGM)</span>,
      children: (
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Select
              value={value.bgmAssetId}
              onChange={(v) => updateValue({ bgmAssetId: v })}
              placeholder="选择 BGM 素材"
              size="small"
              style={{ minWidth: 240 }}
              allowClear
              options={bgmAssets.map((a) => ({ value: a.id, label: a.fileName }))}
            />
            <Tooltip title="AI 推荐接口待后端实现">
              <Button
                size="small"
                icon={<StarOutlined />}
                disabled
              >
                AI 推荐配乐
              </Button>
            </Tooltip>
            {selectedBgm && (
              <Tag color="blue" style={{ fontSize: 11 }}>
                已选：{selectedBgm.fileName}
              </Tag>
            )}
          </div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            BGM 库共 {bgmAssets.length} 首，可手动选择。
          </Text>
        </Space>
      ),
    },
    {
      key: 'transition',
      label: <span><SwapOutlined style={{ marginRight: 6 }} />转场效果{isLongVideo ? '' : '（长视频可用）'}</span>,
      children: (
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <Select
            value={value.transition || 'none'}
            onChange={(v) => updateValue({ transition: v as VideoAdvancedSettingsValue['transition'] })}
            options={transitionOptions}
            size="small"
            style={{ minWidth: 200 }}
            disabled={!isLongVideo}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            转场效果仅作用于长视频分段之间，单段视频内部不生效。
          </Text>
        </Space>
      ),
    },
    {
      key: 'intro-outro',
      label: <span><PlayCircleOutlined style={{ marginRight: 6 }} />片头片尾</span>,
      children: (
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <div>
            <Text style={{ display: 'block', marginBottom: 6, color: 'var(--text-color)' }}>片头素材（图片或视频）</Text>
            <AssetSelector
              category="ai-video"
              mode="single"
              selectedIds={value.introAssetId ? [value.introAssetId] : []}
              onChange={(ids) => updateValue({ introAssetId: ids[0] })}
              placeholder="选择片头素材..."
              pageSize={8}
            />
          </div>
          <div>
            <Text style={{ display: 'block', marginBottom: 6, color: 'var(--text-color)' }}>片尾素材（图片或视频）</Text>
            <AssetSelector
              category="ai-video"
              mode="single"
              selectedIds={value.outroAssetId ? [value.outroAssetId] : []}
              onChange={(ids) => updateValue({ outroAssetId: ids[0] })}
              placeholder="选择片尾素材..."
              pageSize={8}
            />
          </div>
        </Space>
      ),
    },
  ];

  return (
    <Collapse
      items={collapseItems}
      defaultActiveKey={[]}
      ghost
      size="small"
      style={{ background: 'var(--card-bg, #FAF9F7)', borderRadius: 8, padding: '0 8px' }}
    />
  );
};

export default VideoAdvancedSettings;
