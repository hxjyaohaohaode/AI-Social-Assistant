import React from 'react';
import { DatePicker, Tag, Typography } from 'antd';
import { ClockCircleOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';

const { Text } = Typography;

interface ScheduledTimeStepProps {
  /** 当前已选时段 */
  scheduledTime: dayjs.Dayjs | null;
  /** 时段变更回调 */
  onChangeScheduledTime: (time: dayjs.Dayjs | null) => void;
  /** 是否隐藏内置时间选择器（由外部排期模式决定） */
  hideTimePicker?: boolean;
}

/**
 * 发布配置 — 步骤 3：发布时间选择
 *
 * 设计意图：
 *   - hideTimePicker=false：内置 DatePicker，禁用过去日期与已过去的小时/分钟
 *   - hideTimePicker=true：仅以只读方式展示已选时段（由外部排期模式设置）
 *
 * 设计规范合规：
 *   - 浅色基底（rgba 半透明叠加）+ 透明边框（不透明度 20%）
 *   - 无纯硬色（#E85D5D 为柔和珊瑚红）
 *   - 单职责子组件，主文件 ≤300 行
 */
const ScheduledTimeStep: React.FC<ScheduledTimeStepProps> = ({
  scheduledTime,
  onChangeScheduledTime,
  hideTimePicker = false,
}) => {
  return (
    <div>
      <div style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
        <Tag color="blue" style={{ marginRight: 0 }}>3</Tag>
        <Text strong>发布时间</Text>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {hideTimePicker ? '由排期模式决定' : '不选则立即发布'}
        </Text>
      </div>
      {hideTimePicker ? (
        // 隐藏内置时间选择器：仅以只读方式展示已选时段（由外部排期模式设置）
        <div
          style={{
            padding: '8px 12px',
            background: scheduledTime
              ? 'rgba(61, 122, 110, 0.06)'
              : 'rgba(255, 255, 255, 0.5)',
            borderRadius: 8,
            border: '1px solid rgba(209, 208, 204, 0.2)',
            fontSize: 13,
            color: scheduledTime ? '#3D7A6E' : '#8E8D89',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>
            <ClockCircleOutlined />{' '}
            {scheduledTime
              ? `将于 ${scheduledTime.format('YYYY-MM-DD HH:mm')} 定时发布`
              : '请在下方排期模式中选择时段，或留空立即发布'}
          </span>
          {scheduledTime && (
            <a
              onClick={() => onChangeScheduledTime(null)}
              style={{ fontSize: 11, color: '#E85D5D' }}
            >
              清除
            </a>
          )}
        </div>
      ) : (
        <DatePicker
          showTime
          format="YYYY-MM-DD HH:mm"
          value={scheduledTime}
          onChange={onChangeScheduledTime}
          placeholder="立即发布"
          style={{ width: '100%' }}
          allowClear
          disabledDate={(current) => !!current && current.isBefore(dayjs().startOf('day'))}
          disabledTime={(current) => {
            if (!current) return {};
            const now = dayjs();
            // P0-1 修复：选择今天时禁用已过去的小时和分钟，避免定时时间已过
            if (current.isSame(now, 'day')) {
              return {
                disabledHours: () => Array.from({ length: now.hour() }, (_, i) => i),
                disabledMinutes: (selectedHour: number) => {
                  if (selectedHour === now.hour()) {
                    return Array.from({ length: now.minute() }, (_, i) => i);
                  }
                  return [];
                },
              };
            }
            return {};
          }}
        />
      )}
      {!hideTimePicker && scheduledTime && scheduledTime.isAfter(dayjs()) && (
        <Tag color="cyan" style={{ marginTop: 8 }}>
          <ClockCircleOutlined /> 将于 {scheduledTime.format('YYYY-MM-DD HH:mm')} 定时发布
        </Tag>
      )}
    </div>
  );
};

export default ScheduledTimeStep;
