import React, { useEffect, useMemo, useState } from 'react';
import { Card, DatePicker, Select, Button, Space, Typography, Tag, Input } from 'antd';
import { FilterOutlined, CloseCircleOutlined } from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import { getAccounts } from '@/services/matrix';
import type { AnalyticsFilter } from '@/types/dashboard';
import type { PlatformAccount } from '@/types/account';

const { RangePicker } = DatePicker;
const { Text } = Typography;

/**
 * 平台选项（与 publish/constants.tsx 对齐）
 */
const platformOptions = [
  { value: 'douyin', label: '抖音' },
  { value: 'xiaohongshu', label: '小红书' },
  { value: 'wechat_channel', label: '视频号' },
  { value: 'bilibili', label: 'B站' },
];

interface DashboardFilterProps {
  /** 筛选条件变化回调 */
  onChange: (filters: AnalyticsFilter) => void;
  /** 当前筛选条件（受控） */
  value?: AnalyticsFilter;
}

/**
 * Task 17.2: 数据中心筛选器组件
 *
 * 设计意图：
 *   提供统一的多维度筛选能力，覆盖：
 *   - 时间维度：起止日期范围选择
 *   - 平台维度：抖音/小红书/视频号/B站
 *   - 账号维度：从矩阵账号列表选择
 *   - 内容维度：输入 contentId 精确筛选
 *
 * 设计规范合规：
 *   - 无边框设计：使用 Card 容器但保持轻盈
 *   - 渐进式浏览：筛选条件横向排列，一眼可见全部
 *   - 即时反馈：任一条件变化立即触发 onChange
 *   - 可访问性：所有控件附带 label，键盘可达
 */
const DashboardFilter: React.FC<DashboardFilterProps> = ({ onChange, value }) => {
  const [accounts, setAccounts] = useState<PlatformAccount[]>([]);
  const [dateRange, setDateRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [platform, setPlatform] = useState<string | undefined>(value?.platform);
  const [accountId, setAccountId] = useState<string | undefined>(value?.accountId);
  const [contentId, setContentId] = useState<string | undefined>(value?.contentId);

  /**
   * 拉取矩阵账号列表用于账号筛选下拉
   * 仅拉取前 100 条，避免大数据量场景下的性能问题
   */
  useEffect(() => {
    const fetchAccounts = async () => {
      try {
        const result = await getAccounts({ page: 1, pageSize: 100 });
        setAccounts(result.data?.items ?? []);
      } catch {
        setAccounts([]);
      }
    };
    fetchAccounts();
  }, []);

  /**
   * 账号选项：根据当前选择的平台过滤
   */
  const accountOptions = useMemo(() => {
    return accounts
      .filter((acc) => !platform || acc.platform === platform)
      .map((acc) => ({
        value: acc.id,
        label: `${acc.displayName || acc.platformUsername || acc.id.slice(0, 8)} (${acc.platform})`,
      }));
  }, [accounts, platform]);

  /**
   * 当前激活的筛选条件数量（用于显示徽章）
   */
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (dateRange && dateRange[0] && dateRange[1]) count++;
    if (platform) count++;
    if (accountId) count++;
    if (contentId) count++;
    return count;
  }, [dateRange, platform, accountId, contentId]);

  /**
   * 触发筛选条件变化
   * 任一控件变化时立即调用 onChange，无需手动点击"应用"按钮
   */
  const emitChange = (
    next: {
      dateRange?: [Dayjs | null, Dayjs | null] | null;
      platform?: string | undefined;
      accountId?: string | undefined;
      contentId?: string | undefined;
    },
  ) => {
    const dr = next.dateRange !== undefined ? next.dateRange : dateRange;
    const pf = next.platform !== undefined ? next.platform : platform;
    const ai = next.accountId !== undefined ? next.accountId : accountId;
    const ci = next.contentId !== undefined ? next.contentId : contentId;

    const filters: AnalyticsFilter = {};
    if (dr && dr[0] && dr[1]) {
      filters.startDate = dr[0].format('YYYY-MM-DD');
      filters.endDate = dr[1].format('YYYY-MM-DD');
    }
    if (pf) filters.platform = pf;
    if (ai) filters.accountId = ai;
    if (ci) filters.contentId = ci;
    onChange(filters);
  };

  /**
   * 处理日期范围变化
   */
  const handleDateChange = (dates: [Dayjs | null, Dayjs | null] | null) => {
    setDateRange(dates);
    emitChange({ dateRange: dates });
  };

  /**
   * 处理平台变化
   * 平台变化时清空账号选择（因为账号可能不属于新平台）
   */
  const handlePlatformChange = (val: string | undefined) => {
    setPlatform(val);
    setAccountId(undefined);
    emitChange({ platform: val, accountId: undefined });
  };

  /**
   * 处理账号变化
   */
  const handleAccountChange = (val: string | undefined) => {
    setAccountId(val);
    emitChange({ accountId: val });
  };


  /** 应用当前 contentId 状态（用于 onPressEnter / onBlur，事件类型不兼容 onChange） */
  const applyContentId = () => {
    emitChange({ contentId });
  };

  /**
   * 重置所有筛选条件
   */
  const handleReset = () => {
    setDateRange(null);
    setPlatform(undefined);
    setAccountId(undefined);
    setContentId(undefined);
    onChange({});
  };

  return (
    <Card
      size="small"
      style={{ marginBottom: 16 }}
      styles={{ body: { padding: '12px 16px' } }}
    >
      <Space wrap size={[12, 8]}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <FilterOutlined style={{ color: 'var(--primary-color, #4A6FA5)' }} />
          <Text strong style={{ fontSize: 13 }}>
            筛选
          </Text>
          {activeFilterCount > 0 && (
            <Tag color="blue" style={{ margin: 0, fontSize: 10, lineHeight: '16px', padding: '0 4px' }}>
              {activeFilterCount}
            </Tag>
          )}
        </div>

        {/* 时间范围 */}
        <RangePicker
          value={dateRange}
          onChange={handleDateChange}
          size="small"
          allowClear
          placeholder={['开始日期', '结束日期']}
          style={{ width: 240 }}
        />

        {/* 平台筛选 */}
        <Select
          value={platform}
          onChange={handlePlatformChange}
          size="small"
          allowClear
          placeholder="平台"
          options={platformOptions}
          style={{ minWidth: 120 }}
        />

        {/* 账号筛选 */}
        <Select
          value={accountId}
          onChange={handleAccountChange}
          size="small"
          allowClear
          placeholder="账号"
          showSearch
          optionFilterProp="label"
          options={accountOptions}
          style={{ minWidth: 200 }}
          notFoundContent="无匹配账号"
        />

        {/* 内容 ID 筛选（手动输入） */}
        <Input
          value={contentId}
          onChange={(e) => setContentId(e.target.value.trim() || undefined)}
          onPressEnter={applyContentId}
          onBlur={applyContentId}
          size="small"
          allowClear
          placeholder="内容 ID（回车应用）"
          style={{ minWidth: 180 }}
        />

        {/* 重置按钮 */}
        {activeFilterCount > 0 && (
          <Button
            size="small"
            type="text"
            icon={<CloseCircleOutlined />}
            onClick={handleReset}
            style={{ color: 'var(--text-secondary, #6B6A66)' }}
          >
            清空
          </Button>
        )}

        {/* 快捷选项 */}
        <Space size={4}>
          <Button
            size="small"
            type="link"
            onClick={() => {
              const today = dayjs();
              const start = today.subtract(7, 'day');
              handleDateChange([start, today]);
            }}
          >
            近 7 天
          </Button>
          <Button
            size="small"
            type="link"
            onClick={() => {
              const today = dayjs();
              const start = today.subtract(30, 'day');
              handleDateChange([start, today]);
            }}
          >
            近 30 天
          </Button>
        </Space>
      </Space>
    </Card>
  );
};

export default DashboardFilter;
