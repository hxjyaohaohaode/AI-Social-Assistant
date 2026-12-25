/**
 * 矩阵发布 — 手动模式
 *
 * 业务流程：
 *   1. 用户从左侧"未排期内容"列表中选中一个内容
 *   2. 拖拽到右侧日历的某个时间槽（每天分为 8-22 点共 15 个槽）
 *   3. 系统记录排期，并显示已有记录作为参考
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 非对称构图：左 30% 内容列表 + 右 70% 日历
 *   2. 玻璃质感 + Spring 动效
 *   3. 拖拽采用 HTML5 Drag API（兼容性好，无需引入第三方库）
 *   4. 浅色基底 + 灰度调和 + 已排期内容柔和色块
 *
 * 主文件仅承载状态、派生数据与事件路由；视觉子树见 ContentDragList / CalendarGrid。
 */
import React, { useMemo, useState, useCallback } from 'react';
import { Card, Space, Tag, Row, Col } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import Icon from '@/components/Icon';
import type { Content } from '@/types/content';
import type { PublishTask } from '@/services/publish';
import { CALENDAR_DAYS, SLOT_START_HOUR, SLOT_END_HOUR } from './constants';
import ContentDragList from './ContentDragList';
import CalendarGrid from './CalendarGrid';

interface ManualModeProps {
    /** 内容列表（待排期） */
    contents: Content[];
    /** 当前已选内容 ID */
    selectedContentId: string | null;
    /** 选择内容回调 */
    onSelectContent: (id: string) => void;
    /** 已有发布记录（用于日历显示参考） */
    records: PublishTask[];
    /** 当前已选时段 */
    scheduledTime: Dayjs | null;
    /** 时段变更回调（拖拽到日历槽后触发） */
    onChangeScheduledTime: (time: Dayjs) => void;
}

/**
 * 手动模式
 *
 * 左栏：内容列表（可拖拽） — ContentDragList
 * 右栏：7 天 × 15 时段的日历网格（可作为拖放目标） — CalendarGrid
 *
 * 已有发布记录以小色块形式显示在对应槽位，避免重复排期。
 */
const ManualMode: React.FC<ManualModeProps> = ({
    contents,
    selectedContentId,
    onSelectContent,
    records,
    scheduledTime,
    onChangeScheduledTime,
}) => {
    /** 当前显示的起始日期 */
    const [startDay, setStartDay] = useState<Dayjs>(dayjs());
        
    /** 生成日期列表 */
    const days = useMemo(() => {
        return Array.from({ length: CALENDAR_DAYS }, (_, i) => startDay.add(i, 'day'));
    }, [startDay]);

    /** 生成时段列表 */
    const slots = useMemo(() => {
        const arr: number[] = [];
        for (let h = SLOT_START_HOUR; h <= SLOT_END_HOUR; h++) arr.push(h);
        return arr;
    }, []);

    /** 按日期+小时分组已有记录 */
    const recordMap = useMemo(() => {
        const map = new Map<string, PublishTask[]>();
        records.forEach((r) => {
            const ref = r.scheduledAt || r.publishedAt || r.createdAt;
            const t = dayjs(ref);
            const key = `${t.format('YYYY-MM-DD')}-${t.hour()}`;
            const arr = map.get(key);
            if (arr) arr.push(r);
            else map.set(key, [r]);
        });
        return map;
    }, [records]);

    /** 当前选中内容 */
    const selectedContent = useMemo(
        () => contents.find((c) => c.id === selectedContentId) || null,
        [contents, selectedContentId],
    );

    /** 拖拽开始：记录内容 ID */
    const handleDragStart = useCallback(
        (e: React.DragEvent<HTMLDivElement>, contentId: string) => {
            e.dataTransfer.setData('text/plain', contentId);
            e.dataTransfer.effectAllowed = 'copy';
        },
        [],
    );

    /** 拖拽放置：将内容排期到该时段 */
    const handleDrop = useCallback(
        (e: React.DragEvent<HTMLDivElement>, day: Dayjs, hour: number) => {
            e.preventDefault();
            const contentId = e.dataTransfer.getData('text/plain');
            if (!contentId) return;
            onSelectContent(contentId);
            const slot = day.hour(hour).minute(0).second(0).millisecond(0);
            onChangeScheduledTime(slot);
        },
        [onSelectContent, onChangeScheduledTime],
    );

    /** 拖拽悬停：允许放置 */
    const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
    }, []);

    /** 切换周 */
    const handlePrevWeek = () => setStartDay((d) => d.subtract(CALENDAR_DAYS, 'day'));
    const handleNextWeek = () => setStartDay((d) => d.add(CALENDAR_DAYS, 'day'));

    /** 判断槽位是否为当前已选 */
    const isSlotSelected = (day: Dayjs, hour: number): boolean => {
        if (!scheduledTime) return false;
        return (
            scheduledTime.format('YYYY-MM-DD') === day.format('YYYY-MM-DD') &&
            scheduledTime.hour() === hour
        );
    };

    /** 判断是否今天 */
    const isToday = (day: Dayjs): boolean => day.isSame(dayjs(), 'day');

    /** 判断槽位是否过去 */
    const isPast = (day: Dayjs, hour: number): boolean => {
        const slot = day.hour(hour).minute(0).second(0);
        return slot.isBefore(dayjs());
    };

    return (
        <Card
            title={
                <Space>
                    <Icon name="Calendar" size={16} color="#3D7A6E" />
                    <span>手动排期</span>
                    <Tag style={{ background: 'rgba(61, 122, 110, 0.1)', border: 'none', color: '#3D7A6E' }}>
                        拖拽内容到时间槽
                    </Tag>
                </Space>
            }
            extra={
                <Space size={6}>
                    <a
                        onClick={handlePrevWeek}
                        style={{ fontSize: 13, color: '#4A6FA5', cursor: 'pointer', padding: '4px 8px' }}
                    >
                        <Icon name="ChevronLeft" size={12} color="#4A6FA5" /> 前 {CALENDAR_DAYS} 天
                    </a>
                    <a
                        onClick={handleNextWeek}
                        style={{ fontSize: 13, color: '#4A6FA5', cursor: 'pointer', padding: '4px 8px' }}
                    >
                        后 {CALENDAR_DAYS} 天 <Icon name="ChevronRight" size={12} color="#4A6FA5" />
                    </a>
                </Space>
            }
            style={{
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(12px)',
                borderRadius: 16,
                border: '1px solid rgba(209, 208, 204, 0.2)',
            }}
        >
            <Row gutter={[12, 12]}>
                {/* 左栏：内容列表 */}
                <Col xs={24} lg={7}>
                    <ContentDragList
                        contents={contents}
                        selectedContentId={selectedContentId}
                        onSelectContent={onSelectContent}
                        onDragStart={handleDragStart}
                    />
                </Col>
                {/* 右栏：日历网格 */}
                <Col xs={24} lg={17}>
                    <CalendarGrid
                        days={days}
                        slots={slots}
                        recordMap={recordMap}
                        selectedContent={selectedContent}
                        isSlotSelected={isSlotSelected}
                        isToday={isToday}
                        isPast={isPast}
                        onDrop={handleDrop}
                        onDragOver={handleDragOver}
                    />
                </Col>
            </Row>
        </Card>
                            );
};

                            export default ManualMode;
                            
                            
                            
                                
