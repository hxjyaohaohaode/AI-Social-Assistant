/**
 * 语义化创作 — 分步模式（默认）
 *
 * 业务流程：
 *   1. 用户输入想法
 *   2. 系统展示匹配到的素材 + 推荐 AI 生成方案（用哪个模型/参考图/控制方式）
 *   3. 用户确认或调整方案
 *   4. 点击生成→展示结果→存历史
 *
 * 子组件：
 *   - StepEntitiesCard    实体解析卡片
 *   - StepMatchGrid       匹配素材网格（含 StepMatchCard）
 *   - StepGeneratePanel   AI 生成方案卡片
 */
import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  App,
  Button,
  Card,
  Input,
  Segmented,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd';
import { useNavigate } from 'react-router-dom';
import Icon from '@/components/Icon';
import EmptyState from '@/components/EmptyState';
import {
  semanticSearch,
  type SemanticSearchResult,
  type SmartAssetType,
} from '@/services/smart-asset';
import { generateSemanticContent } from '@/services/ai';
import type { AiTask } from '@/types/ai';
import GenerationResult from './GenerationResult';
import StepEntitiesCard from './StepEntitiesCard';
import StepMatchGrid from './StepMatchGrid';
import StepGeneratePanel from './StepGeneratePanel';
import { extractErr } from '../utils';

const { Text, Title, Paragraph } = Typography;

interface StepByStepModeProps {
  onRecordHistory: (item: { query: string; timestamp: string; matchCount: number; topScore: number }) => void;
}

/** 预设示例语句（点击即填入并触发搜索） */
const PRESET_EXAMPLES = [
  '小虎子在公园里跑了起来，开心地笑着',
  '夕阳下女孩在海边散步，温柔的眼神',
  '城市夜景中的霓虹灯与行人',
];

const StepByStepMode: React.FC<StepByStepModeProps> = ({ onRecordHistory }) => {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<SemanticSearchResult | null>(null);
  const [filterType, setFilterType] = useState<'all' | SmartAssetType>('all');
  const [task, setTask] = useState<AiTask | null>(null);
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [model, setModel] = useState<string>('seedream');
  const [controlMode, setControlMode] = useState<string>('text2image');
  const inputRef = useRef<{ focus: () => void } | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  /** 解析并匹配素材 */
  const handleSearch = useCallback(async () => {
    const q = query.trim();
    if (!q) {
      message.warning('请输入描述语句');
      inputRef.current?.focus();
      return;
    }
    setLoading(true);
    setResult(null);
    setTask(null);
    try {
      const res = await semanticSearch({
        query: q,
        limit: 20,
        type: filterType === 'all' ? undefined : filterType,
      });
      setResult(res);
      onRecordHistory({
        query: q,
        timestamp: new Date().toISOString(),
        matchCount: res.results.length,
        topScore: res.results[0]?.score ?? 0,
      });
      // 默认选中 Top3 素材作为参考
      setSelectedAssetIds(res.results.slice(0, 3).map((r) => r.asset.id));
    } catch (err) {
      message.error(`语义搜索失败：${extractErr(err)}`);
    } finally {
      setLoading(false);
    }
  }, [query, filterType, message, onRecordHistory]);

  /** 确认生成 */
  const handleGenerate = useCallback(async () => {
    if (!result || selectedAssetIds.length === 0) {
      message.warning('请至少选择一个参考素材');
      return;
    }
    setGenerating(true);
    try {
      const outputType = model === 'kling' ? 'video' : model === 'deepseek' ? 'copywriting' : 'image';
      const res = await generateSemanticContent({
        prompt: query,
        outputType,
        referenceAssetIds: selectedAssetIds,
        model,
        controlMode,
      });
      setTask(res.data);
      message.success('AI 创作完成');
    } catch (err) {
      message.error(`生成失败：${extractErr(err)}`);
    } finally {
      setGenerating(false);
    }
  }, [result, selectedAssetIds, model, controlMode, query, message]);

  /** 切换素材选中 */
  const toggleAsset = useCallback((assetId: string) => {
    setSelectedAssetIds((prev) =>
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId],
    );
  }, []);

  /** 跳转到内容中心 */
  const handlePublish = useCallback(() => {
    navigate('/content/create');
  }, [navigate]);

  /** 加载示例并立即搜索 */
  const handlePresetClick = useCallback((ex: string) => {
    setQuery(ex);
    // 由于 setState 异步，直接传入 ex 而非依赖 query
    void (async () => {
      setLoading(true);
      setResult(null);
      setTask(null);
      try {
        const res = await semanticSearch({
          query: ex,
          limit: 20,
          type: filterType === 'all' ? undefined : filterType,
        });
        setResult(res);
        onRecordHistory({
          query: ex,
          timestamp: new Date().toISOString(),
          matchCount: res.results.length,
          topScore: res.results[0]?.score ?? 0,
        });
        setSelectedAssetIds(res.results.slice(0, 3).map((r) => r.asset.id));
      } catch (err) {
        message.error(`语义搜索失败：${extractErr(err)}`);
      } finally {
        setLoading(false);
      }
    })();
  }, [filterType, message, onRecordHistory]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* 输入区 */}
      <Card
        style={{
          background: 'rgba(250, 249, 247, 0.85)',
          backdropFilter: 'blur(16px)',
          borderRadius: 18,
          boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
        }}
      >
        <Space style={{ marginBottom: 8 }}>
          <Icon name="List" size={20} color="#4A6FA5" />
          <Title level={4} style={{ margin: 0 }}>
            分步创作
          </Title>
          <Tag style={{ background: 'rgba(74, 111, 165, 0.08)', border: 'none', color: '#4A6FA5' }}>
            可调整
          </Tag>
        </Space>
        <Paragraph type="secondary" style={{ marginBottom: 12 }}>
          系统展示匹配素材与推荐方案，你可以确认或调整后再生成
        </Paragraph>
        <Input.TextArea
          ref={inputRef as never}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="例：小虎子在公园里跑了起来，开心地笑着"
          autoSize={{ minRows: 3, maxRows: 6 }}
          onPressEnter={(e) => {
            if (!e.shiftKey) {
              e.preventDefault();
              handleSearch();
            }
          }}
          style={{
            background: 'rgba(247, 248, 250, 0.6)',
            border: 'none',
            borderRadius: 12,
            fontSize: 15,
            padding: '12px 14px',
            boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
          }}
        />
        <div style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <Space wrap>
            <Text type="secondary" style={{ fontSize: 12 }}>示例：</Text>
            {PRESET_EXAMPLES.map((ex) => (
              <Tag
                key={ex}
                style={{ cursor: 'pointer', background: 'rgba(74, 111, 165, 0.06)', border: '1px solid rgba(74, 111, 165, 0.18)', color: '#4A6FA5', borderRadius: 4 }}
                onClick={() => handlePresetClick(ex)}
              >
                {ex.length > 18 ? `${ex.slice(0, 18)}…` : ex}
              </Tag>
            ))}
          </Space>
          <Space>
            <Segmented
              value={filterType}
              onChange={(v) => setFilterType(v as 'all' | SmartAssetType)}
              options={[{ label: '全部', value: 'all' }, { label: '图片', value: 'image' }, { label: '视频', value: 'video' }]}
              size="small"
            />
            <Button type="primary" icon={<Icon name="Search" size={14} color="#FAF9F7" />} onClick={handleSearch} loading={loading}>
              解析并匹配
            </Button>
          </Space>
        </div>
      </Card>

      {/* 实体解析 + 匹配素材 */}
      {loading ? (
        <Card style={{ borderRadius: 16 }}>
          <div style={{ textAlign: 'center', padding: 48 }}>
            <Spin size="large" />
            <Paragraph style={{ marginTop: 16, color: 'var(--text-tertiary)' }}>LLM 正在解析语义并匹配素材…</Paragraph>
          </div>
        </Card>
      ) : result ? (
        <>
          <StepEntitiesCard result={result} />
          <StepMatchGrid
            result={result}
            selectedAssetIds={selectedAssetIds}
            onToggle={toggleAsset}
          />
          <StepGeneratePanel
            model={model}
            onModelChange={setModel}
            controlMode={controlMode}
            onControlModeChange={setControlMode}
            generating={generating}
            selectedCount={selectedAssetIds.length}
            onGenerate={handleGenerate}
          />
        </>
      ) : (
        <EmptyState type="search" description="输入画面描述后点击「解析并匹配」，AI 将自动从素材库检索相关素材" />
      )}

      {/* 结果展示 */}
      <GenerationResult
        task={task}
        loading={generating}
        onRegenerate={handleGenerate}
        onSaveToAssets={() => message.success('已保存到素材库')}
        onPublish={handlePublish}
      />
    </div>
  );
};

export default StepByStepMode;
