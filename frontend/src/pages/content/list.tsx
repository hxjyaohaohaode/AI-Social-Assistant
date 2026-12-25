import React from 'react';
import { Button, Input, Select, Space, Row, Col, Pagination } from 'antd';
import {
  PlusOutlined, SearchOutlined, UploadOutlined, TagOutlined, DownloadOutlined, DeleteOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import SkeletonCard from '@/components/SkeletonCard';
import EmptyState from '@/components/EmptyState';
import BatchToolbar from '@/components/BatchToolbar';
import { STATUS_FILTER_OPTIONS } from './constants';
import { useContentList } from './useContentList';
import ContentCard from './components/ContentCard';
import BatchTagModal from './components/BatchTagModal';

/**
 * 内容列表页。
 *
 * 设计意图：
 * 1. 顶部搜索 + 状态筛选 + 全选 + 创作入口
 * 2. 批量操作工具栏：发布 / 打标签 / 导出 / 删除
 * 3. 卡片网格：非对称 offset + TiltCard 倾斜悬浮（规范 3.2）
 *
 * 状态与事件逻辑见 useContentList；卡片渲染见 ContentCard。
 */
const ContentListPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    data, loading, loadError, keyword, statusFilter, pagination,
    selectedIds, batchTagModalOpen, batchTagInput, batchTagSubmitting, batchExportLoading,
    setKeyword, setStatusFilter, setSelectedIds,
    setBatchTagModalOpen, setBatchTagInput,
    fetchData, handleDelete, handleCopy,
    toggleSelect, toggleSelectAll,
    handleBatchDelete, handleBatchPublish,
    openBatchTagModal, submitBatchTag, handleBatchExport,
  } = useContentList();

  return (
    <div className="page-container" style={{ position: 'relative' }}>
      {/* Deleted: <SnowFall /> 季节性装饰背景（原 43-45 行）— 全局缺陷清剿任务 5
         删除原因：按"特效服务内容"原则（规范 1.1 内容即设计），全季节常驻的雪花粒子
         与内容列表业务语境无关联，纯装饰不承载信息传递职责，徒增 canvas 渲染开销；
         节令氛围应由内容自身表达，而非无关粒子特效。 */}
      <div style={{ position: 'relative', zIndex: 1 }}>
        <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
          <Col flex="auto">
            <Space>
              <Input
                placeholder="搜索内容..."
                prefix={React.createElement(SearchOutlined)}
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onPressEnter={() => fetchData()}
                style={{ width: 250 }}
              />
              <Select
                placeholder="状态筛选"
                allowClear
                value={statusFilter}
                onChange={(val) => setStatusFilter(val)}
                style={{ width: 120 }}
                options={STATUS_FILTER_OPTIONS}
              />
              {!loading && data.length > 0 && (
                <Button type="link" size="small" onClick={toggleSelectAll}>
                  {data.every((item) => selectedIds.includes(item.id)) ? '取消全选' : '全选当前页'}
                </Button>
              )}
            </Space>
          </Col>
          <Col>
            <Button type="primary" icon={React.createElement(PlusOutlined)} onClick={() => navigate('/content/create')}>
              创作内容
            </Button>
          </Col>
        </Row>

        {/* 批量操作工具栏（任务2） */}
        <BatchToolbar
          selectedCount={selectedIds.length}
          onCancel={() => setSelectedIds([])}
          actions={[
            { key: 'publish', label: '批量发布', icon: React.createElement(UploadOutlined), onClick: handleBatchPublish },
            { key: 'tag', label: '批量打标签', icon: React.createElement(TagOutlined), onClick: openBatchTagModal },
            { key: 'export', label: batchExportLoading ? '导出中...' : '导出 CSV', icon: React.createElement(DownloadOutlined), onClick: handleBatchExport, disabled: batchExportLoading },
            { key: 'delete', label: '批量删除', icon: React.createElement(DeleteOutlined), onClick: handleBatchDelete, danger: true },
          ]}
        />

        {loading ? (
          <SkeletonCard type="card" count={8} />
        ) : loadError ? (
          <EmptyState
            preset="error"
            description={loadError}
            retryText="重新加载"
            onRetry={() => fetchData(pagination.current, pagination.pageSize)}
          />
        ) : data.length === 0 ? (
          <EmptyState
            preset={keyword || statusFilter ? 'no-result' : 'no-data'}
            type="data"
            title={keyword || statusFilter ? '未找到匹配的内容' : '暂无内容数据'}
            description={keyword || statusFilter
              ? '当前搜索/筛选条件下没有匹配内容，可调整条件或清空后重试'
              : '尚未创建任何内容，点击右上角「创作内容」开始你的第一篇创作'}
            retryText="刷新"
            onRetry={() => fetchData(pagination.current, pagination.pageSize)}
          >
            <Button type="primary" icon={React.createElement(PlusOutlined)} onClick={() => navigate('/content/create')}>
              创作内容
            </Button>
          </EmptyState>
        ) : (
          <>
            <Row gutter={[16, 24]}>
              {data.map((item, index) => (
                <Col xs={24} sm={12} md={8} lg={6} key={item.id}>
                  <ContentCard
                    item={item}
                    index={index}
                    isSelected={selectedIds.includes(item.id)}
                    onToggleSelect={toggleSelect}
                    onDelete={handleDelete}
                    onCopy={handleCopy}
                  />
                </Col>
              ))}
            </Row>
            <div style={{ textAlign: 'right', marginTop: 24 }}>
              <Pagination
                current={pagination.current}
                pageSize={pagination.pageSize}
                total={pagination.total}
                onChange={(page, pageSize) => fetchData(page, pageSize)}
                showTotal={(total) => `共 ${total} 条`}
              />
            </div>
          </>
        )}
      </div>

      {/* 批量打标签弹窗（任务2） */}
      <BatchTagModal
        open={batchTagModalOpen}
        submitting={batchTagSubmitting}
        selectedCount={selectedIds.length}
        value={batchTagInput}
        onChange={setBatchTagInput}
        onOk={submitBatchTag}
        onCancel={() => setBatchTagModalOpen(false)}
      />
    </div>
  );
};

export default ContentListPage;
