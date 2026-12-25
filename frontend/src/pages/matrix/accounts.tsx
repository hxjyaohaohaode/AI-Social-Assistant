import React from 'react';
import { Card, Button, Input, Select, Space } from 'antd';
import { PlusOutlined, SearchOutlined, ReloadOutlined, CloudSyncOutlined } from '@ant-design/icons';
import AccountAddModal from './components/AccountAddModal';
import AccountEditModal from './components/AccountEditModal';
import CookieUpdateModal from './components/CookieUpdateModal';
import TypeWriter from '@/components/TypeWriter';
import BatchToolbar from '@/components/BatchToolbar';
import { PLATFORM_FILTER_OPTIONS } from './constants';
import { useMatrixAccounts } from './useMatrixAccounts';
import AccountGrid from './components/AccountGrid';
import BatchGroupModal from './components/BatchGroupModal';

/**
 * 矩阵 / 账号管理页（任务2 增强版）。
 *
 * 集成能力：
 *   - 账号列表（搜索/筛选/分页）
 *   - 单卡操作：健康检查 / 数据同步 / 编辑 / 删除 / OAuth / Cookie / 解绑
 *   - 任务2 批量操作：批量分组 / 批量启用 / 批量停用 / 批量刷新 token / 批量导出 CSV
 *
 * 设计规范：浅色基底、非对称构图、SVG 图标、Spring 动效、无边框。
 *
 * 状态与事件逻辑见 useMatrixAccounts；网格与弹窗见子组件。
 */
const MatrixAccountsPage: React.FC = () => {
  const {
    data, loading, keyword, debouncedKeyword, platformFilter,
    modalOpen, editModalOpen, editingAccount, cookieModalOpen, cookieAccount,
    selectedIds, batchGroupOpen, groups, targetGroupId,
    batchGroupLoading, batchStatusLoading, batchRefreshLoading, batchExportLoading,
    setKeyword, setPlatformFilter, setModalOpen,
    setEditModalOpen, setEditingAccount, setCookieModalOpen, setCookieAccount,
    setSelectedIds, setBatchGroupOpen, setTargetGroupId,
    fetchData, handleHealthCheck, handleSync, handleSyncAll,
    handleEdit, handleCookieUpdate, handleDelete,
    handleBindCookie, handleBindOAuth, handleUnbind,
    toggleSelect, openBatchGroupModal, submitBatchGroup,
    handleBatchStatus, handleBatchRefresh, handleBatchExport,
  } = useMatrixAccounts();

  return (
    <div className="page-container">
      <Card
        title={<TypeWriter text="账号管理" speed={50} />}
        extra={
          <Space>
            <Button icon={React.createElement(CloudSyncOutlined)} onClick={handleSyncAll} loading={loading}>
              全部同步
            </Button>
            <Button type="primary" icon={React.createElement(PlusOutlined)} onClick={() => setModalOpen(true)}>
              绑定账号
            </Button>
          </Space>
        }
      >
        <Space style={{ marginBottom: 16 }} wrap>
          <Input
            placeholder="搜索账号..."
            prefix={React.createElement(SearchOutlined)}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onPressEnter={fetchData}
            style={{ width: 220 }}
          />
          <Select
            placeholder="平台筛选"
            allowClear
            value={platformFilter}
            onChange={setPlatformFilter}
            style={{ minWidth: 120 }}
            options={PLATFORM_FILTER_OPTIONS}
          />
          <Button icon={React.createElement(ReloadOutlined)} onClick={fetchData}>刷新</Button>
        </Space>

        {/* 任务2：批量操作工具栏 */}
        <BatchToolbar
          selectedCount={selectedIds.length}
          onCancel={() => setSelectedIds([])}
          actions={[
            { key: 'group', label: '批量分组', onClick: openBatchGroupModal },
            { key: 'enable', label: '批量启用', onClick: () => handleBatchStatus('active'), disabled: batchStatusLoading },
            { key: 'disable', label: '批量停用', onClick: () => handleBatchStatus('disabled'), disabled: batchStatusLoading, danger: true },
            { key: 'refresh', label: batchRefreshLoading ? '刷新中...' : '刷新 Token', onClick: handleBatchRefresh, disabled: batchRefreshLoading },
            { key: 'export', label: batchExportLoading ? '导出中...' : '导出 CSV', onClick: handleBatchExport, disabled: batchExportLoading },
          ]}
        />

        <AccountGrid
          loading={loading}
          data={data}
          selectedIds={selectedIds}
          platformFilter={platformFilter as string | undefined}
          debouncedKeyword={debouncedKeyword}
          onToggleSelect={toggleSelect}
          onHealthCheck={handleHealthCheck}
          onSync={handleSync}
          onEdit={handleEdit}
          onCookieUpdate={handleCookieUpdate}
          onDelete={handleDelete}
          onBindCookie={handleBindCookie}
          onBindOAuth={handleBindOAuth}
          onUnbind={handleUnbind}
          onRefresh={fetchData}
          onBind={() => setModalOpen(true)}
        />
      </Card>

      <AccountAddModal open={modalOpen} onClose={() => setModalOpen(false)} onSuccess={fetchData} />
      <AccountEditModal
        open={editModalOpen}
        account={editingAccount}
        onClose={() => { setEditModalOpen(false); setEditingAccount(null); }}
        onSuccess={fetchData}
      />
      <CookieUpdateModal
        open={cookieModalOpen}
        account={cookieAccount}
        onClose={() => { setCookieModalOpen(false); setCookieAccount(null); }}
        onSuccess={fetchData}
      />

      {/* 任务2：批量分组 Modal */}
      <BatchGroupModal
        open={batchGroupOpen}
        submitting={batchGroupLoading}
        selectedCount={selectedIds.length}
        groups={groups}
        targetGroupId={targetGroupId}
        onTargetGroupChange={setTargetGroupId}
        onOk={submitBatchGroup}
        onCancel={() => setBatchGroupOpen(false)}
      />
    </div>
  );
};

export default MatrixAccountsPage;
