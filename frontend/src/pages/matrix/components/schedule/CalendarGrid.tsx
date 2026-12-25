import React from 'react';
import { Tooltip, Typography } from 'antd';
import { type Dayjs } from 'dayjs';
import type { PublishTask } from '@/services/publish';
import type { Content } from '@/types/content';

const { Paragraph } = Typography;

interface CalendarGridProps {
  days: Dayjs[];
  slots: number[];
  recordMap: Map<string, PublishTask[]>;
  selectedContent: Content | null;
  isSlotSelected: (day: Dayjs, hour: number) => boolean;
  isToday: (day: Dayjs) => boolean;
  isPast: (day: Dayjs, hour: number) => boolean;
  onDrop: (e: React.DragEvent<HTMLDivElement>, day: Dayjs, hour: number) => void;
  onDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
}

/**
 * 手动调度右栏：7 天 × 15 时段的日历网格（拖放目标）。
 * 设计意图：
 *   1. 表头日期 + 表体时段 × 日期的二维网格
 *   2. 已排期记录以小色块显示（避免重复排期）
 *   3. 选中槽位高亮 + 过去时段半透明（规范 7.1 / 9.1）
 *
 * 从 ManualMode.tsx 抽离以减少主文件长度。
 */
const CalendarGrid: React.FC<CalendarGridProps> = ({
  days,
  slots,
  recordMap,
  selectedContent,
  isSlotSelected,
  isToday,
  isPast,
  onDrop,
  onDragOver,
}) => {
  return (
    <div
      style={{
        background: 'rgba(255, 255, 255, 0.5)',
        borderRadius: 10,
        border: '1px solid rgba(209, 208, 204, 0.2)',
        padding: 8,
        overflow: 'auto',
      }}
    >
      <Paragraph type="secondary" style={{ fontSize: 11, marginBottom: 8, padding: '0 4px' }}>
        拖拽左侧内容到下方时间槽完成排期；色块表示已有发布记录
      </Paragraph>
      {/* 表头：日期 */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `60px repeat(${days.length}, 1fr)`,
          gap: 4,
          marginBottom: 6,
        }}
      >
        <div style={{ fontSize: 11, color: '#8E8D89', padding: '4px 0' }}>时段</div>
        {days.map((d) => {
          const today = isToday(d);
          return (
            <div
              key={d.valueOf()}
              style={{
                fontSize: 11,
                textAlign: 'center',
                padding: '4px 0',
                color: today ? '#4A6FA5' : '#1A1A1E',
                fontWeight: today ? 600 : 400,
                background: today ? 'rgba(74, 111, 165, 0.06)' : 'transparent',
                borderRadius: 4,
              }}
            >
              {d.format('MM/DD')}
              <div style={{ fontSize: 9, opacity: 0.6 }}>
                {d.format('ddd')}
              </div>
            </div>
          );
        })}
      </div>
      {/* 表体：时段 × 日期 */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `60px repeat(${days.length}, 1fr)`,
          gap: 4,
        }}
      >
        {slots.map((hour) => (
          <React.Fragment key={hour}>
            <div
              style={{
                fontSize: 10,
                color: '#8E8D89',
                padding: '4px 0',
                textAlign: 'center',
              }}
            >
              {hour}:00
            </div>
            {days.map((d) => {
              const key = `${d.format('YYYY-MM-DD')}-${hour}`;
              const slotRecords = recordMap.get(key) || [];
              const selected = isSlotSelected(d, hour);
              const past = isPast(d, hour);
              return (
                <div
                  key={key}
                  onDrop={(e) => onDrop(e, d, hour)}
                  onDragOver={onDragOver}
                  style={{
                    minHeight: 28,
                    borderRadius: 6,
                    background: selected
                      ? 'rgba(74, 111, 165, 0.12)'
                      : past
                        ? 'rgba(142, 141, 137, 0.04)'
                        : 'rgba(255, 255, 255, 0.5)',
                    border: selected
                      ? '1px solid #4A6FA5'
                      : '1px solid rgba(209, 208, 204, 0.2)',
                    padding: 2,
                    transition: 'all 0.2s var(--spring-medium)',
                    opacity: past ? 0.5 : 1,
                    cursor: past ? 'not-allowed' : 'default',
                  }}
                >
                  {slotRecords.length > 0 && (
                    <Tooltip title={slotRecords.map((r) => r.contentTitle || r.contentId).join(', ')}>
                      <div
                        style={{
                          fontSize: 9,
                          padding: '2px 4px',
                          background: 'rgba(212, 165, 116, 0.18)',
                          color: '#8B6210',
                          borderRadius: 3,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {slotRecords.length} 条已排
                      </div>
                    </Tooltip>
                  )}
                  {selected && selectedContent && (
                    <div
                      style={{
                        fontSize: 9,
                        padding: '2px 4px',
                        background: '#4A6FA5',
                        color: '#FAF9F7',
                        borderRadius: 3,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {selectedContent.title.slice(0, 6)}…
                    </div>
                  )}
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

export default CalendarGrid;
