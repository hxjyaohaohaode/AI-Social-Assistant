import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { App, Select, Drawer, Descriptions, List, Progress, Button, Pagination, Typography } from 'antd';
import { ArrowDownUp } from 'lucide-react';
import dayjs from 'dayjs';
import { getLeads, getLeadDetail, updateLeadStatus, scoreLead } from '@/services/leads';
import type { Lead, LeadDetail, LeadListParams, LeadPlatform, LeadStatus } from '@/types/leads';
import { AnimatedList } from '@/components/react-bits';
import EmptyState from '@/components/EmptyState';
import SkeletonCard from '@/components/SkeletonCard';
import LeadContactInfo from './components/LeadContactInfo';
import LeadInboxItem, { LEAD_PLATFORM_LABELS, LEAD_STATUS_LABELS } from './components/LeadInboxItem';
import './inbox.less';

/** createdAt 格式化（dayjs，防御畸形日期显示 "-"） */
function formatDateTime(value?: string | null): string {
  if (!value) return '-';
  const d = dayjs(value);
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm') : '-';
}

const LeadsInboxPage: React.FC = () => {
  const { message } = App.useApp();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [params, setParams] = useState<LeadListParams>({ page: 1, pageSize: 10 });
  const [sortByScore, setSortByScore] = useState(false);
  const [detailVisible, setDetailVisible] = useState(false);
  const [currentLead, setCurrentLead] = useState<LeadDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [scoringLeadId, setScoringLeadId] = useState<string | null>(null);

  // useCallback：使 fetchLeads 引用稳定（数据流与原实现一致，仅新增 loadError 展示态）
  const fetchLeads = useCallback(async (searchParams: LeadListParams) => {
    setLoading(true);
    setLoadError(false);
    try {
      const result = await getLeads(searchParams);
      setLeads(result.data?.items ?? []);
      setTotal(result.data?.total ?? 0);
    } catch {
      // 错误从 message 提示升级为页面级错误态（EmptyState error preset + 重试）
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLeads(params);
  }, [fetchLeads, params]);

  const handleViewDetail = useCallback(async (lead: Lead) => {
    setDetailVisible(true);
    setDetailLoading(true);
    try {
      const result = await getLeadDetail(lead.id);
      setCurrentLead(result.data);
    } catch {
      message.error('获取线索详情失败');
    } finally {
      setDetailLoading(false);
    }
  }, [message]);

  const handleStatusChange = useCallback(async (leadId: string, newStatus: LeadStatus) => {
    try {
      await updateLeadStatus(leadId, newStatus);
      message.success('状态已更新');
      fetchLeads(params);
    } catch {
      message.error('更新状态失败');
    }
  }, [message, fetchLeads, params]);

  /**
   * AI 重新评分单条线索
   * 调用后端 POST /leads/:id/score-enhanced（BANT 模型多维度评分）
   * 评分成功后刷新列表，让用户看到最新分数
   */
  const handleRescore = useCallback(async (leadId: string) => {
    setScoringLeadId(leadId);
    try {
      await scoreLead(leadId);
      message.success('AI 评分已更新');
      fetchLeads(params);
    } catch {
      message.error('AI 评分失败');
    } finally {
      setScoringLeadId(null);
    }
  }, [message, fetchLeads, params]);

  // 展示层排序（不动请求参数）：默认按后端返回顺序，可切评分降序
  const displayLeads = useMemo(
    () => (sortByScore ? [...leads].sort((a, b) => b.score - a.score) : leads),
    [leads, sortByScore],
  );

  const listBody = () => {
    if (loadError) {
      return (
        <EmptyState
          preset="error"
          title="线索加载失败"
          description="线索列表请求出现问题，请检查网络后重试"
          retryText="重新加载"
          onRetry={() => fetchLeads(params)}
        />
      );
    }
    if (loading) {
      return <SkeletonCard type="list" count={5} />;
    }
    if (displayLeads.length === 0) {
      return (
        <EmptyState
          preset="no-data"
          title="暂无线索"
          description={
            params.platform || params.status || params.scoreMin !== undefined
              ? '当前筛选条件下暂无线索，可调整筛选条件或清空后重试'
              : '线索收件箱暂时为空，新线索到达后将自动出现在这里'
          }
          retryText="刷新"
          onRetry={() => fetchLeads(params)}
        />
      );
    }
    return (
      <>
        <AnimatedList
          className="leads-inbox-list"
          items={displayLeads.map((l) => l.id)}
          enableArrowNavigation
          onItemSelect={(_id: React.ReactNode, index: number) => handleViewDetail(displayLeads[index])}
          renderItem={(_id: React.ReactNode, index: number, isSelected: boolean) => (
            <LeadInboxItem
              lead={displayLeads[index]}
              selected={isSelected}
              rescoring={scoringLeadId === displayLeads[index].id}
              formattedTime={formatDateTime(displayLeads[index].createdAt)}
              onViewDetail={handleViewDetail}
              onRescore={handleRescore}
              onStatusChange={handleStatusChange}
            />
          )}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
          <Pagination
            current={params.page}
            pageSize={params.pageSize}
            total={total}
            showSizeChanger
            showTotal={(t) => `共 ${t} 条`}
            onChange={(page, pageSize) => setParams({ ...params, page, pageSize })}
          />
        </div>
      </>
    );
  };

  return (
    <div className="page-container">
      <header style={{ marginBottom: 4 }}>
        <h2 className="title-fade-in" style={{ fontSize: 20, fontWeight: 650, margin: 0 }}>
          线索收件箱
        </h2>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          方向键上下浏览，回车打开详情 · 共 {total} 条
        </Typography.Text>
      </header>

      <div className="leads-filter-bar">
        <Select
          placeholder="来源平台"
          allowClear
          variant="borderless"
          style={{ minWidth: 120 }}
          onChange={(val) => setParams({ ...params, platform: val as LeadPlatform, page: 1 })}
          options={Object.entries(LEAD_PLATFORM_LABELS).map(([value, label]) => ({ value, label }))}
        />
        <Select
          placeholder="意向评分"
          allowClear
          variant="borderless"
          style={{ minWidth: 140 }}
          onChange={(val) => {
            if (val === 'high') setParams({ ...params, scoreMin: 70, scoreMax: 100, page: 1 });
            else if (val === 'medium') setParams({ ...params, scoreMin: 40, scoreMax: 69, page: 1 });
            else if (val === 'low') setParams({ ...params, scoreMin: 0, scoreMax: 39, page: 1 });
            else setParams({ ...params, scoreMin: undefined, scoreMax: undefined, page: 1 });
          }}
          options={[
            { value: 'high', label: '高意向(70+)' },
            { value: 'medium', label: '中意向(40-69)' },
            { value: 'low', label: '低意向(<40)' },
          ]}
        />
        <Select
          placeholder="状态"
          allowClear
          variant="borderless"
          style={{ minWidth: 120 }}
          onChange={(val) => setParams({ ...params, status: val as LeadStatus, page: 1 })}
          options={Object.entries(LEAD_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
        />
        <Button
          size="small"
          type={sortByScore ? 'primary' : 'default'}
          ghost={sortByScore}
          icon={<ArrowDownUp size={12} />}
          onClick={() => setSortByScore((v) => !v)}
          style={{ marginLeft: 'auto' }}
        >
          {sortByScore ? '按评分降序' : '按评分排序'}
        </Button>
      </div>

      {listBody()}

      <Drawer
        title={<span className="title-fade-in">线索详情</span>}
        open={detailVisible}
        onClose={() => { setDetailVisible(false); setCurrentLead(null); }}
        width={520}
        loading={detailLoading}
      >
        {currentLead && (
          <>
            <Descriptions
              className="leads-detail-desc"
              layout="vertical"
              column={1}
              size="small"
              style={{ marginBottom: 16 }}
            >
              <Descriptions.Item label="来源">{currentLead.source}</Descriptions.Item>
              <Descriptions.Item label="平台">
                {LEAD_PLATFORM_LABELS[currentLead.platform]}
              </Descriptions.Item>
              <Descriptions.Item label="意向评分">
                <Progress
                  percent={currentLead.score}
                  size="small"
                  style={{ maxWidth: 200 }}
                  strokeColor={currentLead.score >= 70 ? '#3d7a6e' : currentLead.score >= 40 ? '#8b6210' : '#c73e3e'}
                />
              </Descriptions.Item>
              <Descriptions.Item label="状态">
                {LEAD_STATUS_LABELS[currentLead.status]}
              </Descriptions.Item>
              <Descriptions.Item label="内容">{currentLead.content}</Descriptions.Item>
              {currentLead.contactInfo && (
                <Descriptions.Item label="联系方式">
                  <LeadContactInfo raw={currentLead.contactInfo} />
                </Descriptions.Item>
              )}
              <Descriptions.Item label="创建时间">{formatDateTime(currentLead.createdAt)}</Descriptions.Item>
            </Descriptions>
            <section
              style={{
                background: 'var(--color-bg-card, #faf9f7)',
                border: '1px solid rgba(166, 200, 255, 0.2)',
                borderRadius: 12,
                padding: '12px 16px',
              }}
            >
              <div className="title-fade-in" style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                互动记录
              </div>
              <List
                size="small"
                dataSource={currentLead.interactions ?? []}
                renderItem={(item) => (
                  <List.Item>
                    <List.Item.Meta title={item.type} description={item.content} />
                    <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                      {formatDateTime(item.createdAt)}
                    </Typography.Text>
                  </List.Item>
                )}
                locale={{ emptyText: '暂无互动记录' }}
              />
            </section>
          </>
        )}
      </Drawer>
    </div>
  );
};

export default LeadsInboxPage;
