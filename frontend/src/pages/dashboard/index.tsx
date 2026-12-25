/**
 * 数据看板主页面（任务2 - 可拖拽自定义数据看板）
 *
 * 设计意图：
 *   - 重写为可拖拽数据看板（任务2 spec）
 *   - 4 维度指标卡片（内容/平台/客户/AI）
 *   - 5 种卡片类型（大数字/趋势图/进度环/排行榜/热力图）
 *   - 拖拽重排 + 调整大小 + localStorage 持久化
 *   - 30 秒轮询数据刷新
 *
 * 设计规范：
 *   - 浅色基底 #FAF9F7（规范 2.1）
 *   - 无边框，靠阴影区分（规范 7.1 + 任务2.5）
 *   - Spring 动效（规范 6.2）
 *
 * 信息时效：截至 2026-07-19
 */
import React from 'react';
import { ScrollReveal } from '@/components/react-bits';
import DraggableDashboard from './components/draggable/DraggableDashboard';

const DashboardPage: React.FC = () => {
  return (
    <div className="page-container">
      <ScrollReveal delay={0}>
        <DraggableDashboard />
      </ScrollReveal>
    </div>
  );
};

export default DashboardPage;
