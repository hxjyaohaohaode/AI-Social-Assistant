/**
 * 视频生成 — 左栏表单面板。
 *
 * 包含：生成模式 / 提示词 / 负面提示词 / 上传 / 时长 / 模式 / 比例 / 开关 / 高级参数 / 生成按钮。
 * 从 video.tsx 抽离以减少主文件长度。
 */
import React from 'react';
import { Card, Col, Button, Select, Space, Switch, Upload, Input, Tag, Tooltip } from 'antd';
import {
  PictureOutlined, VideoCameraOutlined, ThunderboltOutlined,
  QuestionCircleOutlined, SettingOutlined, FireOutlined,
} from '@ant-design/icons';
import TypeWriter from '@/components/TypeWriter';
import PromptEditor from '../PromptEditor';
import VideoAdvancedSettings from '../VideoAdvancedSettings';
import type { VideoAdvancedSettingsValue } from '../VideoAdvancedSettings';
import { generationModes, ratioOptions, durationOptions, modeOptions } from '../video/constants';

interface VideoFormPanelProps {
  prompt: string;
  setPrompt: (v: string) => void;
  negativePrompt: string;
  setNegativePrompt: (v: string) => void;
  generationMode: 'text2video' | 'image2video' | 'video2video';
  setGenerationMode: (v: 'text2video' | 'image2video' | 'video2video') => void;
  duration: number;
  setDuration: (v: number) => void;
  mode: 'std' | 'pro';
  setMode: (v: 'std' | 'pro') => void;
  aspectRatio: string;
  setAspectRatio: (v: string) => void;
  sound: boolean;
  setSound: (v: boolean) => void;
  optimizePrompt: boolean;
  setOptimizePrompt: (v: boolean) => void;
  autoSaveToAssets: boolean;
  handleAutoSaveChange: (v: boolean) => void;
  imageUrl: string;
  setImageUrl: (v: string) => void;
  imageTailUrl: string;
  setImageTailUrl: (v: string) => void;
  videoUrl: string;
  setVideoUrl: (v: string) => void;
  videoReferType: 'feature' | 'base';
  setVideoReferType: (v: 'feature' | 'base') => void;
  showAdvanced: boolean;
  setShowAdvanced: React.Dispatch<React.SetStateAction<boolean>>;
  advancedSettings: VideoAdvancedSettingsValue;
  setAdvancedSettings: (v: VideoAdvancedSettingsValue) => void;
  isLongVideo: boolean;
  totalSegments: number;
  loading: boolean;
  activeTask: import('@/types/ai').AiTask | null;
  createTrackedBlobUrl: (file: File) => string;
  revokeTrackedBlobUrl: (url: string) => void;
  onOpenCollectionDrawer: () => void;
  onGenerate: () => void;
}

const VideoFormPanel: React.FC<VideoFormPanelProps> = ({
  prompt, setPrompt,
  negativePrompt, setNegativePrompt,
  generationMode, setGenerationMode,
  duration, setDuration,
  mode, setMode,
  aspectRatio, setAspectRatio,
  sound, setSound,
  optimizePrompt, setOptimizePrompt,
  autoSaveToAssets, handleAutoSaveChange,
  imageUrl, setImageUrl,
  imageTailUrl, setImageTailUrl,
  videoUrl, setVideoUrl,
  videoReferType, setVideoReferType,
  showAdvanced, setShowAdvanced,
  advancedSettings, setAdvancedSettings,
  isLongVideo, totalSegments,
  loading, activeTask,
  createTrackedBlobUrl, revokeTrackedBlobUrl,
  onOpenCollectionDrawer, onGenerate,
}) => {
  return (
    <Col xs={24} lg={10}>
      <Card title={<><VideoCameraOutlined /> <TypeWriter text="视频生成" speed={50} /></>} extra={<Tag color={mode === 'pro' ? 'gold' : 'blue'}>{mode === 'pro' ? '1080P' : '720P'}</Tag>}>
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          <div>
            <div style={{ marginBottom: 6, fontWeight: 500, color: 'var(--text-color)' }}>生成模式</div>
            <Select
              value={generationMode}
              onChange={setGenerationMode}
              options={generationModes}
              style={{ width: '100%' }}
              optionRender={(opt) => (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>{opt.label}</span>
                  <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>{opt.data.desc}</span>
                </div>
              )}
            />
          </div>

          <PromptEditor value={prompt} onChange={setPrompt} />

          <div style={{ marginTop: 8, marginBottom: 12 }}>
            <Button
              icon={<FireOutlined style={{ color: '#e8a838' }} />}
              onClick={onOpenCollectionDrawer}
            >
              引用采集参考
            </Button>
          </div>

          <div>
            <div style={{ marginBottom: 4, fontWeight: 500, color: 'var(--text-color)' }}>负面提示词（可选）</div>
            <Input
              value={negativePrompt}
              onChange={(e) => setNegativePrompt(e.target.value)}
              placeholder="不想出现的内容，如：模糊、低质量、水印..."
              allowClear
            />
          </div>

          {generationMode === 'image2video' && (
            <div>
              <div style={{ marginBottom: 4, fontWeight: 500, color: 'var(--text-color)' }}>首帧图片</div>
              <Upload
                maxCount={1}
                accept="image/*"
                customRequest={({ file, onSuccess }) => {
                  if (imageUrl) revokeTrackedBlobUrl(imageUrl);
                  setImageUrl(createTrackedBlobUrl(file as File));
                  onSuccess?.(null);
                }}
                onRemove={() => { if (imageUrl) revokeTrackedBlobUrl(imageUrl); setImageUrl(''); }}
              >
                <Button icon={<PictureOutlined />}>上传首帧图片</Button>
              </Upload>
              {imageUrl && <Tag color="green" style={{ marginTop: 4 }}>已上传首帧</Tag>}
              <div style={{ marginTop: 8 }}>
                <div style={{ marginBottom: 4, fontSize: 13, color: 'var(--text-secondary)' }}>尾帧图片（可选，用于首尾帧控制）</div>
                <Upload
                  maxCount={1}
                  accept="image/*"
                  customRequest={({ file, onSuccess }) => {
                    if (imageTailUrl) revokeTrackedBlobUrl(imageTailUrl);
                    setImageTailUrl(createTrackedBlobUrl(file as File));
                    onSuccess?.(null);
                  }}
                  onRemove={() => { if (imageTailUrl) revokeTrackedBlobUrl(imageTailUrl); setImageTailUrl(''); }}
                >
                  <Button icon={<PictureOutlined />} size="small">上传尾帧图片</Button>
                </Upload>
                {imageTailUrl && <Tag color="blue" style={{ marginTop: 4 }}>已上传尾帧</Tag>}
              </div>
            </div>
          )}

          {generationMode === 'video2video' && (
            <div>
              <div style={{ marginBottom: 4, fontWeight: 500, color: 'var(--text-color)' }}>参考视频</div>
              <Upload
                maxCount={1}
                accept="video/*"
                customRequest={({ file, onSuccess }) => {
                  if (videoUrl) revokeTrackedBlobUrl(videoUrl);
                  setVideoUrl(createTrackedBlobUrl(file as File));
                  onSuccess?.(null);
                }}
                onRemove={() => { if (videoUrl) revokeTrackedBlobUrl(videoUrl); setVideoUrl(''); }}
              >
                <Button icon={<VideoCameraOutlined />}>上传参考视频</Button>
              </Upload>
              {videoUrl && <Tag color="green" style={{ marginTop: 4 }}>已上传视频</Tag>}
              <div style={{ marginTop: 8 }}>
                <span style={{ marginRight: 8, color: 'var(--text-color)' }}>参考类型：</span>
                <Select value={videoReferType} onChange={setVideoReferType} style={{ width: 160 }} options={[
                  { value: 'feature', label: '特征参考（保留风格）' },
                  { value: 'base', label: '基础视频（编辑修改）' },
                ]} />
              </div>
            </div>
          )}

          <div>
            <span style={{ marginRight: 8, color: 'var(--text-color)' }}>时长：</span>
            <Select value={duration} onChange={setDuration} options={durationOptions} style={{ minWidth: 240 }} />
            {isLongVideo && <Tag color="orange" style={{ marginLeft: 8 }}>长视频·自动分段（{totalSegments}段）</Tag>}
          </div>

          <div>
            <span style={{ marginRight: 8, color: 'var(--text-color)' }}>模式：</span>
            <Select value={mode} onChange={(v) => setMode(v as 'std' | 'pro')} options={modeOptions} style={{ minWidth: 240 }} />
          </div>

          <div>
            <span style={{ marginRight: 8, color: 'var(--text-color)' }}>比例：</span>
            <Select value={aspectRatio} onChange={setAspectRatio} options={ratioOptions} style={{ minWidth: 240 }} />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Switch checked={sound} onChange={setSound} />
              <span style={{ color: 'var(--text-color)' }}>音画同步</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Switch checked={optimizePrompt} onChange={setOptimizePrompt} />
              <span style={{ color: 'var(--text-color)' }}>提示词优化</span>
              <Tooltip title="使用MiMo-V2.5视觉模型深度优化提示词，长视频自动拆分为多段提示词">
                <QuestionCircleOutlined style={{ color: 'var(--text-tertiary)', cursor: 'help' }} />
              </Tooltip>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Switch checked={autoSaveToAssets} onChange={handleAutoSaveChange} />
              <span style={{ color: 'var(--text-color)' }}>生成完成后自动入库</span>
              <Tooltip title="开启后，视频生成成功会自动存入素材库，并携带 prompt、模型、时长等生成参数作为元数据，同时自动打标签">
                <QuestionCircleOutlined style={{ color: 'var(--text-tertiary)', cursor: 'help' }} />
              </Tooltip>
            </div>
          </div>

          <Button
            type="default"
            block
            icon={<SettingOutlined />}
            onClick={() => setShowAdvanced((v) => !v)}
          >
            {showAdvanced ? '收起' : '展开'}高级参数（字幕/BGM/转场/片头片尾）
          </Button>

          {showAdvanced && (
            <VideoAdvancedSettings
              value={advancedSettings}
              onChange={setAdvancedSettings}
              isLongVideo={isLongVideo}
            />
          )}

          <Button
            type="primary"
            block
            size="large"
            icon={<ThunderboltOutlined />}
            loading={loading}
            onClick={onGenerate}
            disabled={!!activeTask}
          >
            {loading ? '提交中...' : isLongVideo ? `生成长视频（${duration}秒·${totalSegments}段）` : '生成视频'}
          </Button>
        </Space>
      </Card>
    </Col>
  );
};

export default VideoFormPanel;
