import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { App, Row, Col, Card } from 'antd';
import dayjs from 'dayjs';
import PublishQueue from './components/PublishQueue';
import PublishPreviewPanel from './components/publish/PublishPreviewPanel';
import PublishConfigPanel from './components/publish/PublishConfigPanel';
import ScheduleModeTabs, { type ScheduleMode } from './components/schedule/ScheduleModeTabs';
import AIRecommendMode from './components/schedule/AIRecommendMode';
import RuleMode from './components/schedule/RuleMode';
import ManualMode from './components/schedule/ManualMode';
import { createContentFromAssets } from './utils/createContentFromAssets';
import { getAccounts } from '@/services/matrix';
import { publishContent, getPublishRecords } from '@/services/publish';
import { getContentList, createContent } from '@/services/content';
import { useWebSocketStore } from '@/store/useWebSocketStore';
import type { Asset } from '@/services/assets';
import type { PlatformAccount } from '@/types/account';
import type { Content, ContentCreateParams } from '@/types/content';
import type { PublishTask } from '@/services/publish';
import TypeWriter from '@/components/TypeWriter';

/**
 * 矩阵发布主页面（三模式 Tab 切换版）。
 *
 * 架构：
 * - 顶部：排期模式切换 Tab（AI推荐 / 规则 / 手动），默认 AI推荐，持久化到 localStorage
 * - 中部：左栏发布配置（内容+账号+排期模式）+ 右栏实时预览
 * - 底部：发布队列（WebSocket 实时更新）
 *
 * 设计规范合规：
 * - 主文件 ≤300 行（handlePickAssets 已抽出为工具函数）
 * - 非对称构图：左栏 14/24，右栏 10/24
 * - 三模式 Tab 切换 + localStorage 持久化
 *
 * 流程衔接（任务1）：
 * - 读取 URL query 的 contentId/contentTitle，自动选中该内容并滚动到排期区
 */
const MODE_STORAGE_KEY = 'matrix-publish-mode';

const MatrixPublishPage: React.FC = () => {
  const { message } = App.useApp();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const publishQueueRef = useRef<HTMLDivElement>(null);

  const preselectedContentId = searchParams.get('contentId')
    || (location.state as { preselectedContentId?: string } | null)?.preselectedContentId
    || null;
  const preselectedContentTitle = searchParams.get('contentTitle') ?? '';
  const copywritingResult = (location.state as {
    copywritingResult?: { title: string; content: string; platform: string; style: string; wordCount: number };
  } | null)?.copywritingResult ?? null;

  const [mode, setMode] = useState<ScheduleMode>('aiRecommend');
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [contents, setContents] = useState<Content[]>([]);
  const [selectedContentId, setSelectedContentId] = useState<string | null>(null);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [records, setRecords] = useState<PublishTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [scheduledTime, setScheduledTime] = useState<dayjs.Dayjs | null>(null);

  /** 初始化：从 localStorage 读取上次模式 */
  useEffect(() => {
    try {
      const saved = localStorage.getItem(MODE_STORAGE_KEY);
      if (saved === 'aiRecommend' || saved === 'rule' || saved === 'manual') {
        setMode(saved);
      }
    } catch {
      // localStorage 异常时回退到默认
    }
  }, []);

  /** 切换模式并持久化 */
  const handleModeChange = useCallback((next: ScheduleMode) => {
    setMode(next);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, next);
    } catch {
      // localStorage 写入失败时静默降级
    }
  }, []);

  const fetchRecords = useCallback(async () => {
    try {
      const result = await getPublishRecords({});
      setRecords(result.data?.items ?? []);
    } catch {
      message.error('获取发布记录失败');
    }
  }, [message]);

  // 2026-08-23 实时联动接线：publish:result 推送 → 父页面重新拉取发布记录（子组件 PublishQueue
  // 已有行级 patch 与断连轮询兜底，此处补齐"新记录入队/跨端变更"的列表级即时刷新）
  useEffect(() => {
    const unsubscribe = useWebSocketStore
      .getState()
      .onServerEvent('publish:result', () => {
        void fetchRecords();
      });
    return unsubscribe;
  }, [fetchRecords]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [accountsResult, contentsResult] = await Promise.all([
          getAccounts(),
          getContentList({}),
        ]);
        setAccounts(accountsResult.data?.items ?? (Array.isArray(accountsResult.data) ? accountsResult.data : []));
        const allContents = contentsResult.data?.items ?? [];
        if (preselectedContentId) {
          setContents(allContents);
        } else {
          setContents(allContents.filter((c) => c.status === 'draft' || c.status === 'pending_review'));
        }
        await fetchRecords();
      } catch {
        message.error('获取数据失败');
      }
    };
    fetchData();
  }, [fetchRecords, preselectedContentId]);

  // 流程衔接（任务1）：URL 携带 contentId 时自动选中并滚动到发布队列
  useEffect(() => {
    if (!preselectedContentId) return;
    if (contents.length === 0) return;
    const matched = contents.find((c) => c.id === preselectedContentId);
    if (matched) {
      setSelectedContentId(preselectedContentId);
      message.info(`已预选内容「${matched.title}」，请配置账号与排期后发布`);
      setTimeout(() => {
        publishQueueRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 300);
    } else if (preselectedContentTitle) {
      message.warning(`未找到 ID 为 ${preselectedContentId} 的内容，请手动选择`);
    }
  }, [preselectedContentId, preselectedContentTitle, contents, message]);

  useEffect(() => {
    if (!copywritingResult) return;
    const createDraft = async () => {
      try {
        const result = await createContent({
          title: copywritingResult.title || 'AI 生成文案',
          body: copywritingResult.content,
          contentType: 'article',
          platform: copywritingResult.platform,
          metadata: { source: 'ai-studio/copywriting', style: copywritingResult.style, wordCount: copywritingResult.wordCount },
        } as ContentCreateParams);
        if (result.data) {
          setContents((prev) => [result.data, ...prev]);
          setSelectedContentId(result.data.id);
          message.success('已从 AI 文案创建内容草稿');
        }
      } catch {
        message.error('从文案创建内容草稿失败，请手动选择或创建');
      } finally {
        window.history.replaceState({}, document.title);
      }
    };
    createDraft();
  }, [copywritingResult, message]);

  const handlePublish = async () => {
    if (!selectedContentId || selectedAccountIds.length === 0) return;
    setLoading(true);
    try {
      const shouldSchedule = scheduledTime ? scheduledTime.isAfter(dayjs()) : false;
      const result = await publishContent({
        contentId: selectedContentId,
        accountIds: selectedAccountIds,
        scheduledAt: shouldSchedule ? scheduledTime!.toISOString() : undefined,
      });
      const publishedRecords = Array.isArray(result.data) ? result.data : [];
      const successCount = publishedRecords.filter((r) => r.status !== 'failed').length;
      const failCount = publishedRecords.filter((r) => r.status === 'failed').length;

      if (failCount > 0) {
        const errors = publishedRecords
          .filter((r) => r.status === 'failed')
          .map((r) => `${r.accountName || r.accountId}: ${r.errorMessage}`)
          .join('; ');
        message.warning(`${successCount} 条发布成功，${failCount} 条失败：${errors}`, 6);
      } else if (shouldSchedule) {
        message.success(`已创建 ${successCount} 条定时发布任务`);
      } else {
        message.success(`已创建 ${successCount} 条发布任务`);
      }
      await fetchRecords();
    } catch {
      message.error('发布失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  /** 从素材库选中素材后，创建对应类型的内容草稿并自动选中（SubTask 6.3） */
  const handlePickAssets = useCallback(
    async (assets: Asset[]) => {
      try {
        const content = await createContentFromAssets(assets);
        setContents((prev) => [content, ...prev]);
        setSelectedContentId(content.id);
        message.success(
          assets.length === 1
            ? '已从素材库创建内容草稿'
            : `已从 ${assets.length} 个素材创建混合内容草稿`,
        );
      } catch (err) {
        const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
        const backendMessage = axiosErr.response?.data?.message;
        message.error(`从素材创建内容草稿失败：${backendMessage || axiosErr.message || '未知错误'}`);
      }
    },
    [message],
  );

  // 派生数据：选中内容、选中账号（供右栏预览使用）
  const selectedContent = useMemo(
    () => contents.find((c) => c.id === selectedContentId) || null,
    [contents, selectedContentId],
  );
  const selectedAccounts = useMemo(
    () => accounts.filter((a) => selectedAccountIds.includes(a.id)),
    [accounts, selectedAccountIds],
  );

  /** 渲染当前排期模式组件 */
  const renderScheduleMode = () => {
    switch (mode) {
      case 'rule':
        return (
          <RuleMode
            records={records}
            scheduledTime={scheduledTime}
            onChangeScheduledTime={setScheduledTime}
          />
        );
      case 'manual':
        return (
          <ManualMode
            contents={contents}
            selectedContentId={selectedContentId}
            onSelectContent={setSelectedContentId}
            records={records}
            scheduledTime={scheduledTime}
            onChangeScheduledTime={setScheduledTime}
          />
        );
      case 'aiRecommend':
      default:
        return (
          <AIRecommendMode
            accounts={accounts}
            selectedAccountIds={selectedAccountIds}
            scheduledTime={scheduledTime}
            onChangeScheduledTime={setScheduledTime}
          />
        );
    }
  };

  return (
    <div className="page-container">
      {/* ===== 顶部：排期模式切换 Tab ===== */}
      <ScheduleModeTabs mode={mode} onChangeMode={handleModeChange} />

      {/* ===== 中部：左栏发布配置 + 右栏实时预览 ===== */}
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <PublishConfigPanel
            contents={contents}
            selectedContentId={selectedContentId}
            onSelectContent={setSelectedContentId}
            accounts={accounts}
            selectedAccountIds={selectedAccountIds}
            onChangeAccountIds={setSelectedAccountIds}
            scheduledTime={scheduledTime}
            onChangeScheduledTime={setScheduledTime}
            loading={loading}
            onPublish={handlePublish}
            onPickAssets={handlePickAssets}
            hideTimePicker
          />
        </Col>
        <Col xs={24} lg={10}>
          <PublishPreviewPanel selectedContent={selectedContent} selectedAccounts={selectedAccounts} />
        </Col>
      </Row>

      {/* ===== 排期模式区域 ===== */}
      <div style={{ marginTop: 16 }}>{renderScheduleMode()}</div>

      {/* ===== 发布队列 ===== */}
      <Card
        ref={publishQueueRef as React.Ref<HTMLDivElement>}
        title={<TypeWriter text="发布队列" speed={50} delay={200} />} style={{ marginTop: 16 }}>
        <PublishQueue records={records} />
      </Card>
    </div>
  );
};

export default MatrixPublishPage;
