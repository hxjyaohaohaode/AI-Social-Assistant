import { useEffect, useState, useCallback, useMemo } from 'react';
import { App } from 'antd';
import {
  getLeads, scoreMultiDim, batchScoreMultiDim, autoAssignLead, getLeadStatistics,
  batchScoreByIds, batchAssignLeads, batchUpdateLeadStatus, exportLeads,
} from '@/services/leads';
import { getUsers } from '@/services/users';
import { parsePageItems } from '@/utils/schema-guard';
import type {
  Lead, LeadListParams, LeadStatus, LeadStatistics,
} from '@/types/leads';
import type { UserInfo } from '@/types/api';

/**
 * AI 获客引擎状态与事件管理 Hook。
 * 设计意图：将线索查询、AI 评分、自动分配、批量操作（评分/分配/状态/导出）等逻辑
 * 与视图渲染解耦，使 index.tsx 仅承载布局与组件组合。
 *
 * 关键设计：
 * 1. 评分/分配中状态用 Set 跟踪多个并发
 * 2. 销售人员列表从 /users 动态加载，替代硬编码
 * 3. 批量分配 Modal 选项：自动分配 + 动态销售人员
 */
export const useLeadEngine = () => {
  const { message } = App.useApp();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [params, setParams] = useState<LeadListParams>({ page: 1, pageSize: 10 });
  const [stats, setStats] = useState<LeadStatistics | null>(null);
  const [scoringIds, setScoringIds] = useState<Set<string>>(new Set());
  const [assigningIds, setAssigningIds] = useState<Set<string>>(new Set());
  const [batchScoring, setBatchScoring] = useState(false);

  // ── 任务2：批量操作状态 ──
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchAssignOpen, setBatchAssignOpen] = useState(false);
  const [batchAssignUser, setBatchAssignUser] = useState('');
  const [batchAssignLoading, setBatchAssignLoading] = useState(false);
  const [batchStatusOpen, setBatchStatusOpen] = useState(false);
  const [batchStatusValue, setBatchStatusValue] = useState<LeadStatus | ''>('');
  const [batchStatusLoading, setBatchStatusLoading] = useState(false);
  const [batchExportLoading, setBatchExportLoading] = useState(false);

  // ── 销售人员列表：从后端 /users 动态加载，替代原硬编码 ──
  const [assignableUsers, setAssignableUsers] = useState<UserInfo[]>([]);

  const fetchLeads = useCallback(async (searchParams: LeadListParams) => {
    setLoading(true);
    try {
      const result = await getLeads(searchParams);
      const page_ = parsePageItems<Lead>(result.data, 'lead-engine/leads');
      setLeads(page_.items);
      setTotal(page_.total);
    } catch {
      message.error('获取线索列表失败');
    } finally {
      setLoading(false);
    }
  }, [message]);

  const fetchStats = useCallback(async () => {
    try {
      const result = await getLeadStatistics(30);
      setStats(result.data ?? null);
    } catch {
      // 统计加载失败不阻塞主流程
    }
  }, []);

  /** 拉取销售人员列表（仅展示 isActive 的用户） */
  const fetchAssignableUsers = useCallback(async () => {
    try {
      const result = await getUsers({ page: 1, limit: 100 });
      const items = parsePageItems<UserInfo>(result.data, 'users').items;
      setAssignableUsers(items.filter((u) => u.isActive !== false));
    } catch {
      // 用户列表加载失败不阻塞主流程
    }
  }, []);

  useEffect(() => {
    fetchLeads(params);
    fetchStats();
    fetchAssignableUsers();
  }, [params, fetchLeads, fetchStats, fetchAssignableUsers]);

  /** 批量分配 Modal 选项：自动分配 + 动态销售人员列表 */
  const assignOptions = useMemo(() => {
    const userOptions = assignableUsers.map((u) => ({
      label: u.displayName || u.username,
      value: u.id,
    }));
    return [{ label: '自动分配（按负载均衡）', value: '' }, ...userOptions];
  }, [assignableUsers]);

  /** 单条 AI 多维评分 */
  const handleScore = async (leadId: string) => {
    setScoringIds((prev) => new Set(prev).add(leadId));
    try {
      const result = await scoreMultiDim(leadId);
      const score = result.data;
      if (score) {
        message.success(`评分完成：意向 ${score.intentScore} | 匹配 ${score.matchScore} | 转化 ${score.conversionProbability}`);
      }
      fetchLeads(params);
    } catch {
      message.error('AI 评分失败');
    } finally {
      setScoringIds((prev) => {
        const next = new Set(prev);
        next.delete(leadId);
        return next;
      });
    }
  };

  /** 全量批量评分（保留原有功能） */
  const handleBatchScoreAll = async () => {
    setBatchScoring(true);
    try {
      const result = await batchScoreMultiDim({ limit: 50 });
      const data = result.data;
      if (data) {
        message.success(`批量评分完成：${data.scored}/${data.total} 成功${data.failed > 0 ? `，${data.failed} 失败` : ''}`);
      }
      fetchLeads(params);
    } catch {
      message.error('批量评分失败');
    } finally {
      setBatchScoring(false);
    }
  };

  /** 单条自动分配 */
  const handleAutoAssign = async (leadId: string) => {
    setAssigningIds((prev) => new Set(prev).add(leadId));
    try {
      const result = await autoAssignLead(leadId);
      const data = result.data;
      if (data) {
        message.success(`已分配给 ${data.assignedTo}：${data.reason}`);
      }
      fetchLeads(params);
    } catch {
      message.error('自动分配失败');
    } finally {
      setAssigningIds((prev) => {
        const next = new Set(prev);
        next.delete(leadId);
        return next;
      });
    }
  };

  /** 选中行变化（Table rowSelection 集成） */
  const rowSelection = {
    selectedRowKeys: selectedIds,
    onChange: (keys: React.Key[]) => setSelectedIds(keys.map(String)),
  };

  /** 批量评分（按选中 IDs 精确评分） */
  const handleBatchScoreSelected = useCallback(async () => {
    if (selectedIds.length === 0) {
      message.warning('请先选择要评分的线索');
      return;
    }
    setBatchScoring(true);
    try {
      const result = await batchScoreByIds({ ids: selectedIds });
      const data = result.data;
      if (data) {
        message.success(`批量评分完成：${data.scored}/${data.total} 成功${data.failed > 0 ? `，${data.failed} 失败` : ''}`);
      }
      setSelectedIds([]);
      fetchLeads(params);
    } catch {
      message.error('批量评分失败');
    } finally {
      setBatchScoring(false);
    }
  }, [selectedIds, message, fetchLeads, params]);

  /** 打开批量分配 Modal */
  const openBatchAssign = useCallback(() => {
    if (selectedIds.length === 0) {
      message.warning('请先选择要分配的线索');
      return;
    }
    setBatchAssignUser('');
    setBatchAssignOpen(true);
  }, [selectedIds.length, message]);

  /** 提交批量分配 */
  const submitBatchAssign = useCallback(async () => {
    setBatchAssignLoading(true);
    try {
      const result = await batchAssignLeads({
        ids: selectedIds,
        userId: batchAssignUser || undefined,
      });
      const data = result.data;
      message.success(`已分配 ${data.assigned} 条线索${data.failed > 0 ? `，失败 ${data.failed} 条` : ''}`);
      setBatchAssignOpen(false);
      setSelectedIds([]);
      fetchLeads(params);
    } catch {
      message.error('批量分配失败');
    } finally {
      setBatchAssignLoading(false);
    }
  }, [selectedIds, batchAssignUser, message, fetchLeads, params]);

  /** 打开批量状态变更 Modal */
  const openBatchStatus = useCallback(() => {
    if (selectedIds.length === 0) {
      message.warning('请先选择要变更状态的线索');
      return;
    }
    setBatchStatusValue('');
    setBatchStatusOpen(true);
  }, [selectedIds.length, message]);

  /** 提交批量状态变更 */
  const submitBatchStatus = useCallback(async () => {
    if (!batchStatusValue) {
      message.warning('请选择目标状态');
      return;
    }
    setBatchStatusLoading(true);
    try {
      const result = await batchUpdateLeadStatus({ ids: selectedIds, status: batchStatusValue });
      const data = result.data;
      message.success(`已更新 ${data.updated} 条线索状态${data.failed > 0 ? `，失败 ${data.failed} 条` : ''}`);
      setBatchStatusOpen(false);
      setSelectedIds([]);
      fetchLeads(params);
    } catch {
      message.error('批量状态变更失败');
    } finally {
      setBatchStatusLoading(false);
    }
  }, [batchStatusValue, selectedIds, message, fetchLeads, params]);

  /** 批量导出 CSV */
  const handleBatchExport = useCallback(async () => {
    if (selectedIds.length === 0) {
      message.warning('请先选择要导出的线索');
      return;
    }
    setBatchExportLoading(true);
    try {
      const blob = await exportLeads(selectedIds);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `leads-export-${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      message.success(`已导出 ${selectedIds.length} 条线索`);
    } catch {
      message.error('导出失败，请稍后重试');
    } finally {
      setBatchExportLoading(false);
    }
  }, [selectedIds, message]);

  return {
    // data
    leads, total, loading, params, stats,
    scoringIds, assigningIds, batchScoring,
    selectedIds, batchAssignOpen, batchAssignUser, assignOptions, batchAssignLoading,
    batchStatusOpen, batchStatusValue, batchStatusLoading, batchExportLoading,
    // setters
    setParams, setSelectedIds,
    setBatchAssignOpen, setBatchAssignUser,
    setBatchStatusOpen, setBatchStatusValue,
    // selection
    rowSelection,
    // handlers
    fetchLeads, fetchStats,
    handleScore, handleBatchScoreAll, handleAutoAssign,
    handleBatchScoreSelected, openBatchAssign, submitBatchAssign,
    openBatchStatus, submitBatchStatus, handleBatchExport,
  };
};
