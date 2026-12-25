import React, { useState, useCallback, useEffect } from 'react';
import {
  App,
  Button,
  Input,
  Space,
  Tag,
  Typography,
  Row,
  Col,
  Card,
  Select,
  Switch,
} from 'antd';
import { useNavigate } from 'react-router-dom';
import Icon from '@/components/Icon';
import {
  listSmartAssets,
  type SmartAsset,
} from '@/services/smart-asset';
import { generateSemanticContent } from '@/services/ai';
import type { AiTask } from '@/types/ai';
import GenerationResult from './GenerationResult';
import AssetPickerGrid from './AssetPickerGrid';
import { FLEXIBLE_MODEL_OPTIONS, CONTROL_OPTIONS } from './flexibleModeConstants';

const { Text, Paragraph, Title } = Typography;

interface FlexibleModeProps {
  onRecordHistory: (item: { query: string; timestamp: string; matchCount: number; topScore: number }) => void;
}

/**
 * 语义化创作 — 灵活模式
 *
 * 业务流程：
 *   1. 用户可在任何环节介入：跳过自动匹配手动选素材、修改 AI 参数、混合多素材、选择不同 AI 模型
 *   2. 系统提供智能建议但不强制
 *
 * 设计意图：
 *   1. 三栏布局：左（素材库浏览）/ 中（参数配置）/ 右（生成结果）
 *   2. 非对称构图：左 30% / 中 35% / 右 35%（规范 3.2）
 *   3. 每栏独立可操作，强调用户控制权
 */
const FlexibleMode: React.FC<FlexibleModeProps> = ({ onRecordHistory }) => {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [assets, setAssets] = useState<SmartAsset[]>([]);
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [model, setModel] = useState<string>('seedream');
  const [controlMode, setControlMode] = useState<string>('text2image');
  const [skipAutoMatch, setSkipAutoMatch] = useState<boolean>(true);
  const [generating, setGenerating] = useState(false);
  const [task, setTask] = useState<AiTask | null>(null);
  const [filterType, setFilterType] = useState<'all' | 'image' | 'video'>('all');

  /** 拉取素材库 */
  useEffect(() => {
    const fetchAssets = async () => {
      try {
        const res = await listSmartAssets({
          page: 1,
          pageSize: 30,
          type: filterType === 'all' ? undefined : filterType,
        });
        setAssets(res.items);
      } catch (err) {
        const e = err as { message?: string };
        message.error(`获取素材列表失败：${e.message || '未知错误'}`);
      }
    };
    fetchAssets();
  }, [filterType, message]);

  /** 切换素材选中 */
  const toggleAsset = useCallback((assetId: string) => {
    setSelectedAssetIds((prev) =>
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId],
    );
  }, []);

  /** 生成 */
  const handleGenerate = useCallback(async () => {
    if (!query.trim() && selectedAssetIds.length === 0) {
      message.warning('请输入提示词或选择参考素材');
      return;
    }
    setGenerating(true);
    try {
      const outputType = model === 'kling' || model === 'runway' ? 'video' : model === 'deepseek' ? 'copywriting' : 'image';
      const res = await generateSemanticContent({
        prompt: query.trim() || '基于所选素材生成',
        outputType,
        referenceAssetIds: selectedAssetIds,
        model,
        controlMode,
        extraParams: { skipAutoMatch },
      });
      setTask(res.data);
      onRecordHistory({
        query: query.trim() || '灵活模式生成',
        timestamp: new Date().toISOString(),
        matchCount: selectedAssetIds.length,
        topScore: 1,
      });
      message.success('AI 创作完成');
    } catch (err) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      message.error(`生成失败：${e.response?.data?.message || e.message || '未知错误'}`);
    } finally {
      setGenerating(false);
    }
  }, [query, selectedAssetIds, model, controlMode, skipAutoMatch, message, onRecordHistory]);

  /** 智能建议（不强制） */
  const suggestions: string[] = [];
  if (selectedAssetIds.length === 0) {
    suggestions.push('提示：可选择 1-3 个参考素材以提升生成质量');
  }
  if (selectedAssetIds.length > 3) {
    suggestions.push('提示：参考素材超过 3 个可能稀释主风格，建议精简');
  }
  if (!query.trim()) {
    suggestions.push('提示：输入提示词可让 AI 更精准地理解你的意图');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* 顶部输入 + 全局配置 */}
      <Card
        style={{
          background: 'rgba(250, 249, 247, 0.85)',
          backdropFilter: 'blur(16px)',
          borderRadius: 18,
          boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
        }}
      >
        <Space style={{ marginBottom: 8 }}>
          <Icon name="Activity" size={20} color="#6B5B95" />
          <Title level={4} style={{ margin: 0 }}>
            灵活创作
          </Title>
          <Tag style={{ background: 'rgba(107, 91, 149, 0.12)', border: 'none', color: '#6B5B95' }}>
            完全可控
          </Tag>
        </Space>
        <Paragraph type="secondary" style={{ marginBottom: 12 }}>
          跳过自动匹配、手动选素材、自由调整参数，系统仅提供智能建议不强制
        </Paragraph>
        <Input.TextArea
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="提示词（可选，留空将基于所选素材生成）"
          autoSize={{ minRows: 2, maxRows: 4 }}
          style={{
            background: 'rgba(247, 248, 250, 0.6)',
            border: 'none',
            borderRadius: 12,
            padding: '10px 14px',
            boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
          }}
        />
        {suggestions.length > 0 && (
          <div style={{ marginTop: 10, padding: '8px 12px', background: 'rgba(212, 165, 116, 0.08)', borderRadius: 8, boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)' }}>
            <Space direction="vertical" size={4}>
              {suggestions.map((s, idx) => (
                <Text key={idx} style={{ fontSize: 12, color: '#8B6210' }}>
                  <Icon name="Lightbulb" size={12} color="#D4A574" /> {s}
                </Text>
              ))}
            </Space>
          </div>
        )}
      </Card>

      {/* 三栏布局：素材库 / 参数 / 结果 */}
      <Row gutter={[16, 16]}>
        {/* 左栏：素材库浏览 */}
        <Col xs={24} lg={9}>
          <Card
            title={
              <Space>
                <Icon name="LayoutGrid" size={16} color="#4A6FA5" />
                <span>素材库</span>
                <Tag style={{ background: 'rgba(74, 111, 165, 0.08)', border: 'none', color: '#4A6FA5' }}>
                  已选 {selectedAssetIds.length}
                </Tag>
              </Space>
            }
            extra={
              <Select
                size="small"
                value={filterType}
                onChange={(v) => setFilterType(v as 'all' | 'image' | 'video')}
                style={{ width: 100 }}
                options={[
                  { label: '全部', value: 'all' },
                  { label: '图片', value: 'image' },
                  { label: '视频', value: 'video' },
                ]}
              />
            }
            style={{ background: 'rgba(250, 249, 247, 0.75)', backdropFilter: 'blur(12px)', borderRadius: 16, boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)' }}
            styles={{ body: { maxHeight: 480, overflow: 'auto', padding: 12 } }}
          >
            <AssetPickerGrid
              assets={assets}
              selectedAssetIds={selectedAssetIds}
              onToggle={toggleAsset}
            />
          </Card>
        </Col>

        {/* 中栏：参数配置 */}
        <Col xs={24} lg={8}>
          <Card
            title={
              <Space>
                <Icon name="Settings" size={16} color="#6B5B95" />
                <span>AI 参数</span>
              </Space>
            }
            style={{ background: 'rgba(250, 249, 247, 0.75)', backdropFilter: 'blur(12px)', borderRadius: 16, boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)' }}
          >
            <Space direction="vertical" size={14} style={{ width: '100%' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>
                  AI 模型
                </Text>
                <Select value={model} onChange={setModel} options={FLEXIBLE_MODEL_OPTIONS} style={{ width: '100%' }} />
              </div>
              <div>
                <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>
                  控制方式
                </Text>
                <Select value={controlMode} onChange={setControlMode} options={CONTROL_OPTIONS} style={{ width: '100%' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Space>
                  <Icon name="Info" size={14} color="#8E8D89" />
                  <Text style={{ fontSize: 13 }}>跳过自动匹配</Text>
                </Space>
                <Switch checked={skipAutoMatch} onChange={setSkipAutoMatch} />
              </div>
              <Button
                type="primary"
                size="large"
                block
                icon={<Icon name="Sparkles" size={16} color="#FAF9F7" />}
                onClick={handleGenerate}
                loading={generating}
                style={{ borderRadius: 10, background: 'linear-gradient(135deg, #7B6BA5 0%, #6B5B95 100%)', border: 'none' }}
              >
                立即生成
              </Button>
            </Space>
          </Card>
        </Col>

        {/* 右栏：生成结果 */}
        <Col xs={24} lg={7}>
          <GenerationResult
            task={task}
            loading={generating}
            onRegenerate={handleGenerate}
            onSaveToAssets={() => message.success('已保存到素材库')}
            onPublish={() => navigate('/content/create')}
          />
        </Col>
      </Row>
    </div>
  );
};

export default FlexibleMode;
