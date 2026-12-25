/**
 * 图片生成 — 左栏表单面板。
 *
 * 包含：生成模式 / 素材选择 / 提示词 / 负面提示词 / 参考图影响 / 风格 / 比例 / 数量种子 / 开关 / 生成按钮。
 * 从 image.tsx 抽离以减少主文件长度。
 */
import React from 'react';
import { Card, Col, Button, Select, Space, Switch, Input, Tag, Slider, Tooltip, InputNumber, Alert, Segmented } from 'antd';
import {
  PictureOutlined, ThunderboltOutlined, QuestionCircleOutlined, StopOutlined, FireOutlined,
} from '@ant-design/icons';
import TypeWriter from '@/components/TypeWriter';
import PromptEditor from '../PromptEditor';
import StyleSelector from '../StyleSelector';
import AssetSelector from '../AssetSelector';
import type { Asset } from '@/services/assets';
import type { AiTask } from '@/types/ai';
import type { ImageGenerationMode } from './constants';
import { imageModeOptions, ratioOptions } from './constants';

interface ImageFormPanelProps {
  prompt: string;
  setPrompt: (v: string) => void;
  negativePrompt: string;
  setNegativePrompt: (v: string) => void;
  generationMode: ImageGenerationMode;
  setGenerationMode: (v: ImageGenerationMode) => void;
  style: string | undefined;
  setStyle: (v: string | undefined) => void;
  aspectRatio: string;
  setAspectRatio: (v: string) => void;
  count: number;
  setCount: (v: number) => void;
  seed: number | undefined;
  setSeed: (v: number | undefined) => void;
  imageFidelity: number;
  setImageFidelity: (v: number) => void;
  optimizePrompt: boolean;
  setOptimizePrompt: (v: boolean) => void;
  autoSaveToAssets: boolean;
  handleAutoSaveChange: (v: boolean) => void;
  selectedCharacterIds: string[];
  setSelectedCharacterIds: (ids: string[]) => void;
  selectedCharacters: Asset[];
  setSelectedCharacters: (assets: Asset[]) => void;
  selectedSceneIds: string[];
  setSelectedSceneIds: (ids: string[]) => void;
  selectedScenes: Asset[];
  setSelectedScenes: (assets: Asset[]) => void;
  isMixMode: boolean;
  isRandomMode: boolean;
  needCharacter: boolean;
  needScene: boolean;
  loading: boolean;
  batchRunning: boolean;
  activeTask: AiTask | null;
  generateDisabled: boolean;
  onOpenCollectionDrawer: () => void;
  onGenerate: () => void;
  onCancelBatch: () => void;
}

const ImageFormPanel: React.FC<ImageFormPanelProps> = ({
  prompt, setPrompt,
  negativePrompt, setNegativePrompt,
  generationMode, setGenerationMode,
  style, setStyle,
  aspectRatio, setAspectRatio,
  count, setCount,
  seed, setSeed,
  imageFidelity, setImageFidelity,
  optimizePrompt, setOptimizePrompt,
  autoSaveToAssets, handleAutoSaveChange,
  selectedCharacterIds, setSelectedCharacterIds,
  selectedCharacters, setSelectedCharacters,
  selectedSceneIds, setSelectedSceneIds,
  selectedScenes, setSelectedScenes,
  isMixMode, isRandomMode, needCharacter, needScene,
  loading, batchRunning, activeTask: _activeTask,
  generateDisabled,
  onOpenCollectionDrawer, onGenerate, onCancelBatch,
}) => {
  return (
    <Col xs={24} lg={10}>
      <Card
        title={<><PictureOutlined /> <TypeWriter text="图片生成" speed={50} /></>}
        extra={<Tag color="blue">{imageModeOptions.find((m) => m.value === generationMode)?.desc}</Tag>}
      >
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          <div>
            <div style={{ marginBottom: 8, fontWeight: 500, color: 'var(--text-color)' }}>生成模式</div>
            <Segmented
              value={generationMode}
              onChange={(v) => setGenerationMode(v as ImageGenerationMode)}
              options={imageModeOptions.map((m) => ({ label: m.label, value: m.value }))}
              block
            />
          </div>

          {needCharacter && (
            <div>
              <div style={{ marginBottom: 6, fontWeight: 500, color: 'var(--text-color)' }}>
                人物素材{isMixMode ? '（可多选）' : '（单选）'}
              </div>
              <AssetSelector
                category="character"
                mode={isMixMode ? 'multiple' : 'single'}
                selectedIds={selectedCharacterIds}
                onChange={(ids, assets) => {
                  setSelectedCharacterIds(ids);
                  setSelectedCharacters(assets);
                }}
                placeholder="搜索人物素材..."
              />
            </div>
          )}

          {needScene && (
            <div>
              <div style={{ marginBottom: 6, fontWeight: 500, color: 'var(--text-color)' }}>
                场景素材{isMixMode ? '（可多选）' : '（单选）'}
              </div>
              <AssetSelector
                category="scene"
                mode={isMixMode ? 'multiple' : 'single'}
                selectedIds={selectedSceneIds}
                onChange={(ids, assets) => {
                  setSelectedSceneIds(ids);
                  setSelectedScenes(assets);
                }}
                placeholder="搜索场景素材..."
              />
            </div>
          )}

          {isMixMode && selectedCharacters.length > 0 && selectedScenes.length > 0 && (
            <Alert
              type="info"
              showIcon
              message={`${selectedCharacters.length} 人物 × ${selectedScenes.length} 场景 = ${selectedCharacters.length * selectedScenes.length} 张图片`}
              description="批量串行生成，避免触发 provider 限流。可在结果区查看每张图片的来源组合。"
            />
          )}

          <PromptEditor value={prompt} onChange={setPrompt} mode="image" />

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
              placeholder="不想出现的内容，如：模糊、低质量、水印、变形..."
              allowClear
            />
          </div>

          {!isRandomMode && (
            <div>
              <div style={{ marginBottom: 4, fontSize: 13, color: 'var(--text-secondary)' }}>
                参考图影响程度：{Math.round(imageFidelity * 100)}%
              </div>
              <Slider min={0} max={1} step={0.1} value={imageFidelity} onChange={setImageFidelity} />
            </div>
          )}

          <StyleSelector value={style} onChange={setStyle} />

          <div>
            <span style={{ marginRight: 8, color: 'var(--text-color)' }}>比例：</span>
            <Select value={aspectRatio} onChange={setAspectRatio} options={ratioOptions} style={{ minWidth: 200 }} />
          </div>

          {!isMixMode && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div>
                <span style={{ marginRight: 8, color: 'var(--text-color)' }}>数量：</span>
                <InputNumber min={1} max={4} value={count} onChange={(v) => setCount(v || 1)} />
              </div>
              <div>
                <span style={{ marginRight: 8, color: 'var(--text-color)' }}>种子：</span>
                <InputNumber min={-1} placeholder="随机" value={seed} onChange={(v) => setSeed(v ?? undefined)} style={{ width: 100 }} />
              </div>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <Switch checked={optimizePrompt} onChange={setOptimizePrompt} />
            <span style={{ color: 'var(--text-color)' }}>提示词优化</span>
            <Tooltip title="使用MiMo-V2.5视觉模型深度优化提示词，提升生成质量">
              <QuestionCircleOutlined style={{ color: 'var(--text-tertiary)', cursor: 'help' }} />
            </Tooltip>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <Switch checked={autoSaveToAssets} onChange={handleAutoSaveChange} />
            <span style={{ color: 'var(--text-color)' }}>生成完成后自动入库</span>
            <Tooltip title="开启后，图片生成成功会自动存入素材库，并携带 prompt、模型、尺寸等生成参数作为元数据，同时自动打标签">
              <QuestionCircleOutlined style={{ color: 'var(--text-tertiary)', cursor: 'help' }} />
            </Tooltip>
          </div>

          {batchRunning ? (
            <Button block size="large" danger icon={<StopOutlined />} onClick={onCancelBatch}>
              停止批量生成
            </Button>
          ) : (
            <Button
              type="primary"
              block
              size="large"
              icon={<ThunderboltOutlined />}
              loading={loading}
              onClick={onGenerate}
              disabled={generateDisabled}
            >
              {loading ? '提交中...' : isMixMode ? `批量生成 ${selectedCharacters.length * selectedScenes.length} 张` : `生成${count > 1 ? `${count}张` : ''}图片`}
            </Button>
          )}
        </Space>
      </Card>
    </Col>
  );
};

export default ImageFormPanel;
