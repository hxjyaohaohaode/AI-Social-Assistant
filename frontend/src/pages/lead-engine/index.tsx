import React from 'react';
import { Card, Table, Space, Button, Select } from 'antd';
import {
  ThunderboltOutlined, ReloadOutlined, DownloadOutlined, UserSwitchOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import type { LeadListParams, LeadPlatform, LeadStatus } from '@/types/leads';
import SkeletonList from '@/components/SkeletonList';
import TypeWriter from '@/components/TypeWriter';
import BatchToolbar from '@/components/BatchToolbar';
import { PLATFORM_FILTER_OPTIONS, STATUS_FILTER_OPTIONS } from './constants';
import { useLeadEngine } from './useLeadEngine';
import { buildLeadColumns } from './columns';
import LeadStatsCards from './components/LeadStatsCards';
import BatchAssignModal from './components/BatchAssignModal';
import BatchStatusModal from './components/BatchStatusModal';

/**
 * Task 19：AI 获客引擎 — 线索列表页（任务2 增强版）。
 *
 * 集成能力：
 *   - 线索列表（筛选/分页）+ 批量选择（任务2）
 *   - AI 多维评分（单条/批量/选中批量）
 *   - 自动分配销售人员（单条/批量）
 *   - 批量状态变更（任务2）
 *   - 批量导出 CSV（任务2）
 *   - 统计看板（按状态/来源/分配人）
 *
 * 设计规范：浅色基底、非对称构图、SVG 图标、Spring 动效、无边框。
 *
 * 状态与事件逻辑见 useLeadEngine；列定义见 columns；弹窗与统计卡见子组件。
 */
const LeadEnginePage: React.FC = () => {
  const navigate = useNavigate();
  const {
    leads, total, loading, params, stats,
    scoringIds, assigningIds, batchScoring,
    selectedIds, batchAssignOpen, batchAssignUser, assignOptions, batchAssignLoading,
    batchStatusOpen, batchStatusValue, batchStatusLoading, batchExportLoading,
    setParams, setSelectedIds,
    setBatchAssignOpen, setBatchAssignUser,
    setBatchStatusOpen, setBatchStatusValue,
    rowSelection,
    fetchLeads, fetchStats,
    handleScore, handleBatchScoreAll, handleAutoAssign,
    handleBatchScoreSelected, openBatchAssign, submitBatchAssign,
    openBatchStatus, submitBatchStatus, handleBatchExport,
  } = useLeadEngine();

  const columns = buildLeadColumns({
    scoringIds,
    assigningIds,
    onShowDetail: (id) => navigate(`/customer/lead-engine/${id}`),
    onScore: handleScore,
    onAutoAssign: handleAutoAssign,
  });

  return (
    <div className="page-container">
      <Card
        title={<TypeWriter text="AI 获客引擎" speed={50} />}
        extra={
          <Space>
            <Button icon={<ThunderboltOutlined />} loading={batchScoring} onClick={handleBatchScoreAll}>全量评分</Button>
            <Button icon={<ReloadOutlined />} onClick={() => { fetchLeads(params); fetchStats(); }}>刷新</Button>
          </Space>
        }
      >
        {/* 统计看板：Task 19.3 */}
        <LeadStatsCards stats={stats} />

        <Space style={{ marginBottom: 16 }} wrap>
          <Select
            placeholder="平台筛选" allowClear style={{ minWidth: 120 }}
            value={params.platform}
            onChange={(v) => setParams({ ...params, platform: v as LeadPlatform, page: 1 } as LeadListParams)}
            options={PLATFORM_FILTER_OPTIONS}
          />
          <Select
            placeholder="状态筛选" allowClear style={{ minWidth: 120 }}
            value={params.status}
            onChange={(v) => setParams({ ...params, status: v as LeadStatus, page: 1 } as LeadListParams)}
            options={STATUS_FILTER_OPTIONS}
          />
        </Space>

        {/* 任务2：批量操作工具栏 */}
        <BatchToolbar
          selectedCount={selectedIds.length}
          onCancel={() => setSelectedIds([])}
          actions={[
            { key: 'score', label: '批量评分', icon: <ThunderboltOutlined />, onClick: handleBatchScoreSelected, disabled: batchScoring },
            { key: 'assign', label: '批量分配', icon: <UserSwitchOutlined />, onClick: openBatchAssign },
            { key: 'status', label: '批量状态', onClick: openBatchStatus },
            {
              key: 'export', label: batchExportLoading ? '导出中...' : '导出 CSV',
              icon: <DownloadOutlined />, onClick: handleBatchExport, disabled: batchExportLoading,
            },
          ]}
        />

        {loading ? (
          <SkeletonList rows={5} />
        ) : (
          <Table
            rowKey="id" columns={columns} dataSource={leads} size="middle"
            rowSelection={rowSelection}
            scroll={{ x: 900 }}
            pagination={{
              current: params.page, pageSize: params.pageSize, total,
              showSizeChanger: true, showTotal: (t) => `共 ${t} 条`,
              onChange: (page, pageSize) => setParams({ ...params, page, pageSize }),
            }}
          />
        )}
      </Card>

      {/* 批量分配 Modal */}
      <BatchAssignModal
        open={batchAssignOpen}
        submitting={batchAssignLoading}
        selectedCount={selectedIds.length}
        value={batchAssignUser}
        options={assignOptions}
        onChange={setBatchAssignUser}
        onOk={submitBatchAssign}
        onCancel={() => setBatchAssignOpen(false)}
      />

      {/* 批量状态变更 Modal */}
      <BatchStatusModal
        open={batchStatusOpen}
        submitting={batchStatusLoading}
        selectedCount={selectedIds.length}
        value={batchStatusValue}
        onChange={setBatchStatusValue}
        onOk={submitBatchStatus}
        onCancel={() => setBatchStatusOpen(false)}
      />
    </div>
  );
};

export default LeadEnginePage;
