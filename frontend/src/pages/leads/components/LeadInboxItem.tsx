import React from 'react';
import { Progress, Select, Button } from 'antd';
import { Zap, Clock } from 'lucide-react';
import type { Lead, LeadPlatform, LeadStatus } from '@/types/leads';

/**
 * 线索收件箱列表条目（配合 react-bits/AnimatedList 的 renderItem 使用）
 *
 * 视觉：燕麦白微渐变卡 + 选中态靛青左侧条（与 AnimatedList 选中语言一致）；
 * 布局非对称：左主信息流（平台/摘要/评分），右侧操作列窄化退让。
 */

export const LEAD_PLATFORM_LABELS: Record<LeadPlatform, string> = {
  douyin: '抖音',
  xiaohongshu: '小红书',
  wechat_channel: '视频号',
  other: '其他',
};

const PLATFORM_CHIP: Record<LeadPlatform, { bg: string; fg: string }> = {
  douyin: { bg: 'rgba(91, 125, 177, 0.10)', fg: '#3f5f8f' },
  xiaohongshu: { bg: 'rgba(232, 93, 93, 0.10)', fg: '#c73e3e' },
  wechat_channel: { bg: 'rgba(111, 175, 155, 0.12)', fg: '#3d7a6e' },
  other: { bg: 'var(--color-bg-elevated, #f2f1ed)', fg: 'var(--color-text-secondary, #6b6a66)' },
};

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: '新线索',
  contacted: '已联系',
  qualified: '已确认',
  converted: '已转化',
  lost: '已流失',
};

const STATUS_CHIP: Record<LeadStatus, { bg: string; fg: string }> = {
  new: { bg: 'rgba(91, 125, 177, 0.10)', fg: '#3f5f8f' },
  contacted: { bg: 'rgba(74, 111, 165, 0.12)', fg: '#4a6fa5' },
  qualified: { bg: 'rgba(212, 165, 116, 0.14)', fg: '#8b6210' },
  converted: { bg: 'rgba(111, 175, 155, 0.14)', fg: '#3d7a6e' },
  lost: { bg: 'var(--color-bg-elevated, #f2f1ed)', fg: 'var(--color-text-secondary, #6b6a66)' },
};

const scoreColor = (score: number): string =>
  score >= 70 ? '#3d7a6e' : score >= 40 ? '#8b6210' : '#c73e3e';

interface LeadInboxItemProps {
  lead: Lead;
  selected: boolean;
  rescoring: boolean;
  formattedTime: string;
  onViewDetail: (lead: Lead) => void;
  onRescore: (leadId: string) => void;
  onStatusChange: (leadId: string, status: LeadStatus) => void;
}

const LeadInboxItem: React.FC<LeadInboxItemProps> = ({
  lead,
  selected,
  rescoring,
  formattedTime,
  onViewDetail,
  onRescore,
  onStatusChange,
}) => {
  const platform = PLATFORM_CHIP[lead.platform];
  const status = STATUS_CHIP[lead.status];

  return (
    <div
      className={`lead-item${selected ? ' lead-item--selected' : ''}`}
      onClick={() => onViewDetail(lead)}
      role="button"
      tabIndex={-1}
      aria-label={`查看线索详情：${lead.content.slice(0, 30)}`}
    >
      <div className="lead-item__main">
        <div className="lead-item__meta">
          <span className="lead-item__chip" style={{ background: platform.bg, color: platform.fg }}>
            {LEAD_PLATFORM_LABELS[lead.platform]}
          </span>
          <span className="lead-item__chip" style={{ background: status.bg, color: status.fg }}>
            {LEAD_STATUS_LABELS[lead.status]}
          </span>
          <span className="lead-item__source">{lead.source}</span>
          <span className="lead-item__time">
            <Clock size={11} />
            {formattedTime}
          </span>
        </div>
        <div className="lead-item__content">{lead.content}</div>
        <div className="lead-item__score">
          <Progress
            percent={lead.score}
            showInfo={false}
            size="small"
            strokeColor={scoreColor(lead.score)}
            trailColor="var(--color-bg-elevated, #f2f1ed)"
            style={{ width: 120, margin: 0 }}
          />
          <span className="lead-item__score-num" style={{ color: scoreColor(lead.score) }}>
            {lead.score}
          </span>
        </div>
      </div>
      <div className="lead-item__ops" onClick={(e) => e.stopPropagation()}>
        <Button type="link" size="small" onClick={() => onViewDetail(lead)}>
          详情
        </Button>
        <Button
          type="link"
          size="small"
          icon={<Zap size={12} />}
          loading={rescoring}
          onClick={() => onRescore(lead.id)}
        >
          重新评分
        </Button>
        <Select
          size="small"
          variant="borderless"
          value={lead.status}
          style={{ width: 86 }}
          onChange={(val: LeadStatus) => onStatusChange(lead.id, val)}
          options={Object.entries(LEAD_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
        />
      </div>
    </div>
  );
};

export default LeadInboxItem;
