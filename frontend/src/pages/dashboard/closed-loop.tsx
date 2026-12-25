import React, { useState, useEffect, useCallback } from 'react';
import { Button, Space, Spin, Segmented, App } from 'antd';
import {
  ReloadOutlined, ThunderboltOutlined, LineChartOutlined,
  BarChartOutlined, SyncOutlined,
} from '@ant-design/icons';
import { get, post } from '@/services/api';
import TypeWriter from '@/components/TypeWriter';
import OverviewPanel from './components/closed-loop/OverviewPanel';
import PipelinePanel from './components/closed-loop/PipelinePanel';
import type { FeedbackReport } from './components/closed-loop/types';

/**
 * 数据闭环看板主页面。
 *
 * 架构说明：
 * - 状态管理、数据加载、事件处理保留在主文件
 * - 四个面板（概览/策略权重/优化建议/闭环流程）拆分为独立子组件
 * - 类型定义提取到 components/closed-loop/types.ts
 *
 * 设计规范合规：
 * - 主文件 ≤300 行（设计规范要求）
 * - 使用 Promise.allSettled 容错加载（单个端点失败不拖累其他数据展示）
 * - Segmented 切换面板，渐进式浏览（设计规范第八章）
 */
const ClosedLoopDashboard: React.FC = () => {
  const { message } = App.useApp();

  const [report, setReport] = useState<FeedbackReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('overview');

  // 加载数据（返回 boolean 表示是否成功，供 handleCollect 判断）
  const loadData = useCallback(async (collect = false): Promise<boolean> => {
    setLoading(true);
    try {
      if (collect) {
        await post('/feedback-loop/collect');
      }
      // 使用 allSettled：单个端点失败不拖累其他数据展示（容错优于 Promise.all）
      // 全局缺陷清剿任务 8：原"策略权重/优化建议"两个永久 disabled Tab 已整体移除——
      // 已核实后端无对应数据源（feedback-loop 控制器仅 collect/report/daily-report 三端点，
      // 全库无 strategy-weight/optimization-advice 路由），按"不许永久 disabled 占位"原则删除；
      // 待后端补齐数据源后随面板组件一并恢复。现仅拉取 report 单端点，保留 allSettled 容错形态。
      const [reportRes] = await Promise.allSettled([
        get<FeedbackReport>('/feedback-loop/report'),
      ]);
      // get<T> 返回 ApiResponse<T>，.data 即为 T 类型数据；rejected 时回退到空值
      setReport(reportRes.status === 'fulfilled' ? reportRes.value.data || null : null);

      if (reportRes.status === 'rejected') {
        message.error('加载数据失败');
        return false;
      }
      return true;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '加载数据失败';
      message.error(errorMsg);
        return false;
    } finally {
      setLoading(false);
    }
  }, [message]);

    useEffect(() => { loadData(); }, [loadData]);

  // 修复：原代码无论 loadData 成功失败都显示"数据回收完成"，现在根据返回值判断
  const handleCollect = async () => {
    setCollecting(true);
    const ok = await loadData(true);
    setCollecting(false);
    if (ok) {
      message.success('数据回收完成');
    }
  };
  return (
    
    <div className="page-container" style={{ padding: 16 }}>
      <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>
          <LineChartOutlined style={{ marginRight: 8, color: '#4A6FA5' }} />
          <TypeWriter text="数据闭环看板" speed={60} />
        </h2>
        <Space>
          <Button
            type="primary"
            icon={<ReloadOutlined />}
            loading={collecting}
            onClick={handleCollect}
          >
            手动回收数据
          </Button>
          <Button
            icon={<ThunderboltOutlined />}
            onClick={() => loadData()}
          >
            刷新
          </Button>
        </Space>
      </div>

      <Spin spinning={loading}>
        <Segmented
          options={[
            { label: <span><BarChartOutlined style={{ marginRight: 4 }} />数据概览</span>, value: 'overview' },
            { label: <span><SyncOutlined style={{ marginRight: 4 }} />闭环流程</span>, value: 'pipeline' },
          ]}
          value={activeTab}
          onChange={(val) => setActiveTab(val as string)}
          style={{ marginBottom: 16 }}
        />
        {activeTab === 'overview' && <OverviewPanel report={report} />}
        {activeTab === 'pipeline' && (
          <PipelinePanel
            collecting={collecting}
            hasReport={!!report}
            lastStage={report?.lastStage}
          />
        )}
      </Spin>
    </div>
  );
};

export default ClosedLoopDashboard;
