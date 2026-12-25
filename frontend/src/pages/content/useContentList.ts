import { useEffect, useState, useRef, useCallback } from 'react';
import { App, message as antdMessage } from 'antd';
import { useNavigate } from 'react-router-dom';
import {
  getContentList, deleteContent, batchDeleteContents, batchTagContents, exportContents,
} from '@/services/content';
import type { Content, ContentStatus } from '@/types/content';
import { useConfirm } from '@/components/ConfirmDialog';

/**
 * 内容列表页状态与事件管理 Hook。
 * 设计意图：将列表查询、批量操作（删除/发布/打标签/导出）、防抖搜索等逻辑
 * 与视图渲染解耦，使 list.tsx 仅承载布局与组件组合。
 *
 * 关键设计：
 * 1. 搜索防抖：keyword 变化后延迟 400ms 触发查询，避免频繁请求
 * 2. ref 暂存最新 keyword / statusFilter，避免 useEffect 依赖 fetchData 导致重复请求
 * 3. 批量删除走 ConfirmDialog.batchDelete（危险操作二次确认）
 */
export const useContentList = () => {
  const { message } = App.useApp();
  const confirm = useConfirm();
  const navigate = useNavigate();

  const [data, setData] = useState<Content[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<ContentStatus | undefined>();
  const [pagination, setPagination] = useState({ current: 1, pageSize: 12, total: 0 });

  // ── 批量操作状态 ──
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchTagModalOpen, setBatchTagModalOpen] = useState(false);
  const [batchTagInput, setBatchTagInput] = useState('');
  const [batchTagSubmitting, setBatchTagSubmitting] = useState(false);
  const [batchExportLoading, setBatchExportLoading] = useState(false);

  // 搜索防抖：keyword 变化后延迟 400ms 触发查询，避免频繁请求（性能优化 5）
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 保存最新的 keyword 和 statusFilter 到 ref，避免 useEffect 依赖 fetchData 导致重复请求
  const keywordRef = useRef(keyword);
  const statusFilterRef = useRef(statusFilter);
  keywordRef.current = keyword;
  statusFilterRef.current = statusFilter;

  const fetchData = useCallback(async (page = 1, pageSize = 12) => {
    setLoading(true);
    setLoadError(null);
    try {
      const result = await getContentList({
        page,
        pageSize,
        keyword: keywordRef.current || undefined,
        status: statusFilterRef.current,
      });
      const { items, total } = result.data;
      setData(items);
      setPagination((prev) => ({ ...prev, current: page, pageSize, total: total || items.length }));
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '获取内容列表失败';
      setLoadError(errorMsg);
      message.error(errorMsg);
    } finally {
      setLoading(false);
    }
  }, [message]);

  // statusFilter 变化时立即查询
  useEffect(() => {
    fetchData();
  }, [statusFilter, fetchData]);

  // keyword 变化时防抖查询
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      fetchData();
    }, 400);
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [keyword, fetchData]);

  const handleDelete = useCallback(async (id: string, title: string) => {
    try {
      await deleteContent(id);
      message.success(`已删除内容「${title}」`);
      fetchData(pagination.current, pagination.pageSize);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '删除失败，请稍后重试';
      message.error(errorMsg);
    }
  }, [fetchData, message, pagination.current, pagination.pageSize]);

  const handleCopy = useCallback((item: Content) => {
    // 复制内容数据到创建页预填
    navigate('/content/create', {
      state: {
        copyFrom: {
          title: item.title,
          body: item.body,
          contentType: item.contentType,
          hashtags: item.hashtags,
          coverText: item.coverText,
        },
      },
    });
  }, [navigate]);

  /** 切换单个选中 */
  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id],
    );
  }, []);

  /** 全选 / 取消全选（仅当前页） */
  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      const allSelected = data.every((item) => prev.includes(item.id));
      if (allSelected) {
        return prev.filter((id) => !data.some((item) => item.id === id));
      }
      const newIds = [...prev];
      data.forEach((item) => {
        if (!newIds.includes(item.id)) newIds.push(item.id);
      });
      return newIds;
    });
  }, [data]);

  /** 批量删除（危险操作 → ConfirmDialog.batchDelete + 二次确认） */
  const handleBatchDelete = useCallback(() => {
    if (selectedIds.length === 0) {
      message.warning('请先选择要删除的内容');
      return;
    }
    confirm.batchDelete({
      count: selectedIds.length,
      title: '批量删除内容',
      onOk: async () => {
        try {
          const result = await batchDeleteContents({ ids: selectedIds });
          message.success(`已移入回收站 ${result.data.deleted} 项${result.data.failed > 0 ? `，失败 ${result.data.failed} 项` : ''}`);
          setSelectedIds([]);
          fetchData(pagination.current, pagination.pageSize);
        } catch (err) {
          const errorMsg = err instanceof Error ? err.message : '批量删除失败，请稍后重试';
          message.error(errorMsg);
          throw err;
        }
      },
    });
  }, [selectedIds, confirm, message, fetchData, pagination.current, pagination.pageSize]);

  /** 批量发布（跳转到发布页，携带 contentIds 列表） */
  const handleBatchPublish = useCallback(() => {
    if (selectedIds.length === 0) {
      message.warning('请先选择要发布的内容');
      return;
    }
    if (selectedIds.length === 1) {
      // 单选直接跳转
      const matched = data.find((item) => item.id === selectedIds[0]);
      const params = new URLSearchParams({
        contentId: selectedIds[0],
        contentTitle: matched?.title ?? '',
      });
      navigate(`/matrix/publish?${params.toString()}`);
      return;
    }
    confirm.publish({
      title: '批量发布内容',
      content: `你已选择 ${selectedIds.length} 个内容。即将跳转发布页，可在发布队列中依次配置每个内容的账号与排期。`,
      okText: '去发布',
      onOk: () => {
        // 跳转到发布页，第一个内容作为预选，其余通过 state 传递 IDs
        const firstId = selectedIds[0];
        const matched = data.find((item) => item.id === firstId);
        const params = new URLSearchParams({
          contentId: firstId,
          contentTitle: matched?.title ?? '',
          batchIds: selectedIds.join(','),
        });
        navigate(`/matrix/publish?${params.toString()}`);
      },
    });
  }, [selectedIds, data, confirm, message, navigate]);

  /** 打开批量打标签弹窗 */
  const openBatchTagModal = useCallback(() => {
    if (selectedIds.length === 0) {
      message.warning('请先选择要打标签的内容');
      return;
    }
    setBatchTagInput('');
    setBatchTagModalOpen(true);
  }, [selectedIds, message]);

  /** 提交批量打标签 */
  const submitBatchTag = useCallback(async () => {
    const tags = batchTagInput
      .split(/[,\s，]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tags.length === 0) {
      antdMessage.warning('请输入至少一个标签');
      return;
    }
    setBatchTagSubmitting(true);
    try {
      const result = await batchTagContents({ ids: selectedIds, tags, mode: 'add' });
      message.success(`已为 ${result.data.updated} 个内容添加 ${tags.length} 个标签${result.data.failed > 0 ? `，失败 ${result.data.failed} 项` : ''}`);
      setBatchTagModalOpen(false);
      setSelectedIds([]);
      fetchData(pagination.current, pagination.pageSize);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '批量打标签失败，请稍后重试';
      message.error(errorMsg);
    } finally {
      setBatchTagSubmitting(false);
    }
  }, [batchTagInput, selectedIds, message, fetchData, pagination.current, pagination.pageSize]);

  /** 批量导出为 CSV */
  const handleBatchExport = useCallback(async () => {
    if (selectedIds.length === 0) {
      message.warning('请先选择要导出的内容');
      return;
    }
    setBatchExportLoading(true);
    try {
      const blob = await exportContents(selectedIds);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `content-export-${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      message.success(`已导出 ${selectedIds.length} 个内容`);
      // 不清空选择，方便用户继续操作
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '导出失败，请稍后重试';
      message.error(errorMsg);
    } finally {
      setBatchExportLoading(false);
    }
  }, [selectedIds, message]);

  return {
    // data
    data, loading, loadError, keyword, statusFilter, pagination,
    selectedIds, batchTagModalOpen, batchTagInput, batchTagSubmitting, batchExportLoading,
    // setters
    setKeyword, setStatusFilter, setSelectedIds,
    setBatchTagModalOpen, setBatchTagInput,
    // handlers
    fetchData, handleDelete, handleCopy,
    toggleSelect, toggleSelectAll,
    handleBatchDelete, handleBatchPublish,
    openBatchTagModal, submitBatchTag, handleBatchExport,
  };
};
