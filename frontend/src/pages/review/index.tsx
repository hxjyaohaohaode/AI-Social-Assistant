import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { App } from 'antd';
import {
  listPendingReview,
  approveReview,
  rejectReview,
  regenerateReview,
} from '@/services/review';
import type { ReviewTask } from '@/types/closed-loop';
import SkeletonList from '@/components/SkeletonList';
import EmptyState from '@/components/EmptyState';
import PreviewPanel from './components/PreviewPanel';
import InfoPanel from './components/InfoPanel';
import ReviewActions from './components/ReviewActions';
import RollbackModal from './components/RollbackModal';
import ReviewToolbar from './components/ReviewToolbar';
import {
  filterReviewTasks,
  type ContentTypeFilter,
  type UrgencyFilter,
} from './constants';

/**
 * 审核中心 — 单页快速审核
 *
 * 业务背景：
 *   公司运营只有 1 人，3 级审核（初/复/终）的 RBAC 代码保留在后端以备扩展，
 *   但 UI 简化为单页：运营员看 1 次即可决定（通过 / 回退 / 重生成）。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 单页大图布局：左 60% 大图预览 / 右 40% 信息面板 / 底部固定操作栏
 *   2. 三按钮操作：通过审核 / 回退到环节 / 打回重生成
 *   3. 键盘快捷键：← → 切换 / 1 2 3 操作 / Space 放大
 *   4. 顶部进度条 + 筛选（内容类型/平台/紧急程度）
 *   5. 浅色基底 #FAF9F7 / 无边框 / 微渐变按钮 / Spring 动效 / 60fps
 *
 * 后端 API：
 *   - POST /api/review/{id}/approve   通过审核
 *   - POST /api/review/{id}/reject    回退到环节（rollbackStage 字段标识目标环节）
 *   - POST /api/review/{id}/regenerate 打回重生成
 */
const ReviewPage: React.FC = () => {
  const { message } = App.useApp();
  const [tasks, setTasks] = useState<ReviewTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [actionLoading, setActionLoading] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [rollbackOpen, setRollbackOpen] = useState(false);
  const [filterType, setFilterType] = useState<ContentTypeFilter>('all');
  const [filterPlatform, setFilterPlatform] = useState<string>('all');
  const [filterUrgency, setFilterUrgency] = useState<UrgencyFilter>('all');

  /** 拉取待审核任务列表 */
  const fetchTasks = useCallback(async () => {
    setLoading(true);
    try {
      const result = await listPendingReview({ page: 1, pageSize: 50 });
      setTasks(result.data?.items ?? []);
    } catch {
      message.error('获取审核列表失败');
      setTasks([]);
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  /** 筛选后的任务列表（纯函数抽离至 constants.ts） */
  const filteredTasks = useMemo(
    () => filterReviewTasks(tasks, filterType, filterPlatform, filterUrgency),
    [tasks, filterType, filterPlatform, filterUrgency],
  );

  /** 当前展示的任务 */
  const currentTask = filteredTasks[currentIndex] || null;
  const total = filteredTasks.length;
  const reviewed = currentIndex;

  /** 切换到上一个 / 下一个 */
  const goPrev = useCallback(() => {
    setCurrentIndex((idx) => Math.max(0, idx - 1));
    setZoomed(false);
  }, []);
  const goNext = useCallback(() => {
    setCurrentIndex((idx) => Math.min(filteredTasks.length - 1, idx + 1));
    setZoomed(false);
  }, [filteredTasks.length]);

  /** 通过审核 */
  const handleApprove = useCallback(async () => {
    if (!currentTask) return;
    setActionLoading(true);
    try {
      await approveReview(currentTask.id, { comment: '审核通过' });
      message.success('已通过审核');
      setTasks((prev) => prev.filter((t) => t.id !== currentTask.id));
      setCurrentIndex((idx) => Math.max(0, Math.min(idx, filteredTasks.length - 2)));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '操作失败';
      message.error(`审核通过失败：${msg}`);
    } finally {
      setActionLoading(false);
    }
  }, [currentTask, message, filteredTasks.length]);

  /** 确认回退到环节 */
  const handleConfirmRollback = useCallback(
    async (data: { rollbackStage: 'topic' | 'creation' | 'platform_adaptation'; reason: string }) => {
      if (!currentTask) return;
      setActionLoading(true);
      try {
        await rejectReview(currentTask.id, {
          rollbackStage: data.rollbackStage,
          rejectReason: `回退到${data.rollbackStage === 'topic' ? '选题' : data.rollbackStage === 'creation' ? '创作' : '平台适配'}环节`,
          comment: data.reason,
        });
        message.success('已回退到所选环节');
        setRollbackOpen(false);
        setTasks((prev) => prev.filter((t) => t.id !== currentTask.id));
        setCurrentIndex((idx) => Math.max(0, Math.min(idx, filteredTasks.length - 2)));
      } catch (err) {
        const msg = err instanceof Error ? err.message : '操作失败';
        message.error(`回退失败：${msg}`);
      } finally {
        setActionLoading(false);
      }
    },
    [currentTask, message, filteredTasks.length],
  );

  /** 打回重生成 */
  const handleRegenerate = useCallback(async () => {
    if (!currentTask) return;
    setActionLoading(true);
    try {
      await regenerateReview(currentTask.id, { comment: '打回重生成' });
      message.success('已触发 AI 重新生成，原内容保留为历史版本');
      setTasks((prev) => prev.filter((t) => t.id !== currentTask.id));
      setCurrentIndex((idx) => Math.max(0, Math.min(idx, filteredTasks.length - 2)));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '操作失败';
      message.error(`打回重生成失败：${msg}`);
    } finally {
      setActionLoading(false);
    }
  }, [currentTask, message, filteredTasks.length]);

  /** 键盘快捷键 */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // 输入框聚焦时禁用快捷键
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return;
      }
      if (rollbackOpen) return;
      switch (e.key) {
        case 'ArrowLeft':
          goPrev();
          break;
        case 'ArrowRight':
          goNext();
          break;
        case '1':
          handleApprove();
          break;
        case '2':
          setRollbackOpen(true);
          break;
        case '3':
          handleRegenerate();
          break;
        case ' ':
          e.preventDefault();
          setZoomed((z) => !z);
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goPrev, goNext, handleApprove, handleRegenerate, rollbackOpen]);

  if (loading) {
    return (
      <div className="page-container" style={{ maxWidth: '100%', padding: '20px 32px' }}>
        <SkeletonList rows={3} />
      </div>
    );
  }

  const hasFilter = filterType !== 'all' || filterPlatform !== 'all' || filterUrgency !== 'all';

  return (
    <div
      className="page-container"
      style={{
        maxWidth: '100%',
        padding: '20px 32px 100px',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
        minHeight: 'calc(100vh - 80px)',
      }}
    >
      {/* 顶部：标题 + 进度 + 筛选 */}
      <ReviewToolbar
        currentIndex={currentIndex}
        total={total}
        reviewed={reviewed}
        filterType={filterType}
        filterPlatform={filterPlatform}
        filterUrgency={filterUrgency}
        onFilterTypeChange={(v) => { setFilterType(v); setCurrentIndex(0); }}
        onFilterPlatformChange={(v) => { setFilterPlatform(v); setCurrentIndex(0); }}
        onFilterUrgencyChange={(v) => { setFilterUrgency(v); setCurrentIndex(0); }}
      />

      {/* 主体：左 60% 预览 / 右 40% 信息面板 */}
      {currentTask ? (
        <div style={{ display: 'flex', gap: 16, flex: 1, minHeight: 480 }}>
          <div style={{ flex: '0 0 60%' }}>
            <PreviewPanel task={currentTask} zoomed={zoomed} onToggleZoom={() => setZoomed((z) => !z)} />
          </div>
          <div style={{ flex: '1 1 40%' }}>
            <InfoPanel task={currentTask} />
          </div>
        </div>
      ) : (
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(245, 243, 239, 0.5)',
            borderRadius: 14,
          }}
        >
          <EmptyState
            preset={hasFilter ? 'no-result' : 'no-data'}
            type="task"
            title={hasFilter ? '当前筛选条件下无待审内容' : '审核队列已清空'}
            description={hasFilter
              ? '可尝试切换筛选条件查看其他待审内容'
              : '所有待审内容均已处理完毕，可在筛选条件中切换查看历史记录'}
            retryText="刷新"
            onRetry={fetchTasks}
          />
        </div>
      )}

      {/* 底部固定操作栏 */}
      <ReviewActions
        onApprove={handleApprove}
        onOpenRollback={() => setRollbackOpen(true)}
        onRegenerate={handleRegenerate}
        loading={actionLoading}
        hasTask={!!currentTask}
      />

      {/* 回退到环节 Modal */}
      <RollbackModal
        open={rollbackOpen}
        contentTitle={currentTask?.contentTitle}
        onCancel={() => setRollbackOpen(false)}
        onConfirm={handleConfirmRollback}
        loading={actionLoading}
      />
    </div>
  );
};

export default ReviewPage;
