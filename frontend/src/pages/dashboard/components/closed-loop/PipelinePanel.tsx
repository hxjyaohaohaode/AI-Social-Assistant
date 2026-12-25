import React from 'react';
import { Steps, Tag } from 'antd';
import {
  ApiOutlined, RobotOutlined, FileTextOutlined, UploadOutlined,
  SyncOutlined, LineChartOutlined,
} from '@ant-design/icons';

interface PipelinePanelProps {
  collecting: boolean;
  hasReport: boolean;
  /**
   * 闭环流程最后完成的阶段索引（0-5）
   * 来自后端 FeedbackReport.lastStage，未传或 undefined 时回退到 4（数据回收阶段）
   * 0=数据采集 1=AI分析 2=智能创作 3=自动发布 4=数据回收 5=策略优化
   */
  lastStage?: number;
}

/**
 * 闭环流程面板：展示六步闭环流程的当前状态。
 *
 * 从 closed-loop.tsx 提取。
 * 流程：数据采集 → AI 分析 → 智能创作 → 自动发布 → 数据回收 → 策略优化。
 *
 * 修复说明：原 current={4} 写死，现基于后端 lastStage 动态渲染，
 * 让步骤指示器反映真实进度而非固定值。
 */
const PipelinePanel: React.FC<PipelinePanelProps> = ({ collecting, hasReport, lastStage }) => {
  // 后端未返回 lastStage 时回退到 4（数据回收阶段），保持向后兼容
  const currentStage = typeof lastStage === 'number' ? lastStage : 4;

  /**
   * 根据阶段索引和步骤索引推算每一步的状态
   * - i < currentStage → finish（已完成）
   * - i === currentStage → process（进行中，第 5 步考虑 collecting 状态）
   * - i > currentStage → wait（等待中）
   */
  const getStatus = (stepIndex: number): 'finish' | 'process' | 'wait' => {
    if (stepIndex < currentStage) return 'finish';
    if (stepIndex === currentStage) return 'process';
    return 'wait';
  };

  return (
    <div>
      <Steps
        direction="vertical"
        size="small"
        current={currentStage}
        items={[
          {
            title: '1. 数据采集',
            description: '多平台自动采集行业爆款、对标账号内容',
            icon: <ApiOutlined />,
            status: getStatus(0),
          },
          {
            title: '2. AI 分析',
            description: 'AI 智能分析内容DNA、识别趋势、发现机会',
            icon: <RobotOutlined />,
            status: getStatus(1),
          },
          {
            title: '3. 智能创作',
            description: '基于分析结果自动生成文案/图片/视频内容',
            icon: <FileTextOutlined />,
            status: getStatus(2),
          },
          {
            title: '4. 自动发布',
            description: '多平台自动发布，智能调度最佳时间',
            icon: <UploadOutlined />,
            status: getStatus(3),
          },
          {
            title: '5. 数据回收',
            description: '定时回收各平台效果数据，异常自动告警',
            icon: <SyncOutlined spin={collecting} />,
            status: hasReport ? 'finish' : getStatus(4),
          },
          {
            title: '6. 策略优化',
            description: '基于回收数据自动优化策略，AI生成建议',
            icon: <LineChartOutlined />,
            status: hasReport ? 'finish' : getStatus(5),
          },
        ]}
      />

      <div style={{ textAlign: 'center', marginTop: 16 }}>
        <Tag icon={<SyncOutlined spin />} color="processing">
          数据每30分钟自动回收 · 策略每4小时自动更新 · AI日报每日自动生成
        </Tag>
      </div>
    </div>
  );
};

export default PipelinePanel;
