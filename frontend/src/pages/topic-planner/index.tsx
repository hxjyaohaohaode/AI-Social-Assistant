/**
 * 选题规划页 - 主页面（状态管理 + 布局编排）。
 *
 * 设计意图：
 *   主组件只负责页面级状态、URL 参数处理与子组件编排。
 *   事件回调与 Modal 状态由 useTopicActions 钩子接管；
 *   数据加载由 useTopics 钩子接管。
 *
 * 子组件懒加载策略：
 *   - Modal 类组件（用户交互后才显示）使用 React.lazy 懒加载
 *   - 首屏卡片组件保持同步导入，避免 Suspense 闪烁
 *
 * 后端接口：见 hooks/useTopics.ts / hooks/useTopicActions.ts
 */

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { App, Button, Form, Space, Typography } from 'antd';
import { PlusOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { generateTopicsFromHotspots } from '@/services/topic-planner';
import { getCollectionContent } from '@/services/collection';
import type { Topic, TopicSource } from '@/types/closed-loop';
import { useTopics } from './hooks/useTopics';
import { useTopicActions } from './hooks/useTopicActions';
import type { CreateTopicFormValues } from './types';
import type { RecommendFormValue } from './components/AIRecommendCard';
import InsightTopicsCard from './components/InsightTopicsCard';
import GeneratedTopicsCard from './components/GeneratedTopicsCard';
import AIRecommendCard from './components/AIRecommendCard';
import CollectionListCard from './components/CollectionListCard';
import TopicTabsCard from './components/TopicTabsCard';

// Modal 类组件懒加载（非首屏，减少首屏 JS 体积）
const CreateTopicModal = React.lazy(() => import('./components/CreateTopicModal'));
const HotspotModal = React.lazy(() => import('./components/HotspotModal'));

const { Title, Text } = Typography;

const TopicPlannerPage: React.FC = () => {
  const { message } = App.useApp();
  const [form] = Form.useForm<CreateTopicFormValues>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const {
    topics, topicsLoading, loadTopics,
    insightTopics, insightLoading, loadInsightTopics,
    recentCollections, collectionsLoading, loadRecentCollections,
    historyTopics, historyLoading, loadHistoryTopics,
  } = useTopics();

  const actions = useTopicActions({ form, loadTopics });

  const [recommendForm, setRecommendForm] = useState<RecommendFormValue>({
    platform: 'douyin', industry: '', targetAudience: '', count: 5,
  });

  // Task 11.2: AI 智能选题（基于热点）
  const [hotspotModalOpen, setHotspotModalOpen] = useState(false);
  const [hotspotGenerating, setHotspotGenerating] = useState(false);
  const [selectedHotspotIds, setSelectedHotspotIds] = useState<string[]>([]);
  const [hotspotPlatform, setHotspotPlatform] = useState<string>('');
  const [hotspotCount, setHotspotCount] = useState(5);
  const [generatedTopics, setGeneratedTopics] = useState<Topic[]>([]);

  // Task 11.3: 历史选题（按 source 过滤）
  const [activeTab, setActiveTab] = useState<'current' | 'history'>('current');
  const [historySource, setHistorySource] = useState<TopicSource | ''>('');

  // 切换到历史 Tab 时加载
  useEffect(() => {
    if (activeTab === 'history') {
      loadHistoryTopics(historySource);
    }
  }, [activeTab, historySource, loadHistoryTopics]);

  // 处理 fromCollection URL 参数（从采集模块跳转过来时自动打开创建 Modal）
  useEffect(() => {
    const fromCollectionId = searchParams.get('fromCollection');
    if (!fromCollectionId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await getCollectionContent(fromCollectionId);
        if (cancelled) return;
        const content = res.data;
        if (!content) {
          message.warning('未找到对应的采集记录');
          return;
        }
        actions.openCreateModalWithCollection(content);
        const next = new URLSearchParams(searchParams);
        next.delete('fromCollection');
        setSearchParams(next, { replace: true });
      } catch {
        if (!cancelled) message.error('拉取采集记录详情失败');
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams.get('fromCollection')]);

  const handleOpenHotspotModal = () => {
    setSelectedHotspotIds([]);
    setHotspotPlatform('');
    setHotspotCount(5);
    setHotspotModalOpen(true);
  };

  const handleGenerateFromHotspots = async () => {
    if (selectedHotspotIds.length === 0) {
      message.warning('请至少选择 1 条采集热点');
      return;
    }
    setHotspotGenerating(true);
    try {
      const result = await generateTopicsFromHotspots({
        hotspotIds: selectedHotspotIds,
        count: hotspotCount,
        platform: hotspotPlatform || undefined,
      });
      const newTopics = result.data || [];
      setGeneratedTopics(newTopics);
      message.success(`AI 生成了 ${newTopics.length} 个选题建议`);
      setHotspotModalOpen(false);
      await loadTopics();
    } catch (err) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`生成失败：${backendMessage || axiosErr.message || '未知错误'}`);
    } finally {
      setHotspotGenerating(false);
    }
  };

  const collectionList = useMemo(() => recentCollections.slice(0, 10), [recentCollections]);

  // 历史选题复用：跳转到内容创建页（与 actions.handleAdoptTopic 行为一致）
  const handleAdoptHistoryTopic = (topic: Topic) => {
    const params = new URLSearchParams({
      fromTopic: topic.id,
      title: topic.title,
      desc: topic.description,
      platform: topic.platform,
    });
    navigate(`/content/create?${params.toString()}`);
  };

  return (
    <div style={{ padding: 24, background: '#f7f8fa', minHeight: '100vh' }}>
      {/* 顶部 Header */}
      <div style={{ marginBottom: 24, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <Title level={3} style={{ marginBottom: 4 }}>选题规划</Title>
          <Text type="secondary">基于 AI 分析行业趋势与爆款特征，智能推荐高潜力选题</Text>
        </div>
        <Space>
          <Button
            icon={<ThunderboltOutlined style={{ color: '#e8a838' }} />}
            onClick={handleOpenHotspotModal}
            style={{ borderRadius: 8 }}
          >
            基于热点生成选题
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => actions.openCreateModalWithCollection(null)} style={{ borderRadius: 8 }}>
            手动创建选题
          </Button>
        </Space>
      </div>

      <InsightTopicsCard
        topics={insightTopics}
        loading={insightLoading}
        onRefresh={loadInsightTopics}
        onAdopt={actions.handleAdoptTopic}
      />

      <GeneratedTopicsCard
        topics={generatedTopics}
        onAdopt={actions.handleAdoptTopic}
        onClear={() => setGeneratedTopics([])}
      />

      <AIRecommendCard
        form={recommendForm}
        onFormChange={setRecommendForm}
        onRecommend={() => actions.handleRecommend(recommendForm)}
        recommending={actions.recommending}
      />

      <CollectionListCard
        collections={collectionList}
        loading={collectionsLoading}
        onRefresh={loadRecentCollections}
        onItemClick={(item) => actions.openCreateModalWithCollection(item)}
      />

      <TopicTabsCard
        activeTab={activeTab}
        onTabChange={setActiveTab}
        topics={topics}
        topicsLoading={topicsLoading}
        onStatusChange={actions.handleStatusChange}
        onDelete={actions.handleDelete}
        historyTopics={historyTopics}
        historyLoading={historyLoading}
        historySource={historySource}
        onHistorySourceChange={setHistorySource}
        onReloadHistory={() => loadHistoryTopics(historySource)}
        onAdoptTopic={handleAdoptHistoryTopic}
      />

      {/* Modal 懒加载，Suspense 兜底 */}
      <Suspense fallback={null}>
        <CreateTopicModal
          open={actions.createModalOpen}
          confirming={actions.creating}
          referencedCollection={actions.referencedCollection}
          form={form}
          onOk={actions.handleCreateTopic}
          onCancel={actions.handleCreateModalCancel}
        />
      </Suspense>

      <Suspense fallback={null}>
        <HotspotModal
          open={hotspotModalOpen}
          confirming={hotspotGenerating}
          collections={collectionList}
          collectionsLoading={collectionsLoading}
          selectedIds={selectedHotspotIds}
          hotspotPlatform={hotspotPlatform}
          hotspotCount={hotspotCount}
          onSelectedIdsChange={setSelectedHotspotIds}
          onPlatformChange={setHotspotPlatform}
          onCountChange={setHotspotCount}
          onRefreshCollections={loadRecentCollections}
          onOk={handleGenerateFromHotspots}
          onCancel={() => setHotspotModalOpen(false)}
        />
      </Suspense>
    </div>
  );
};

export default TopicPlannerPage;
