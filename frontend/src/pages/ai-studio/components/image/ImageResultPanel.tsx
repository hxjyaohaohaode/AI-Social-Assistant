/**
 * 图片生成 — 右栏结果面板。
 *
 * 包含：批量进度 / 单任务加载动画 / 空状态 / 结果网格。
 * 从 image.tsx 抽离以减少主文件长度。
 */
import React from 'react';
import { Col, Card, Space, Tag, Progress, Typography } from 'antd';
import { CheckCircleOutlined } from '@ant-design/icons';
import TypeWriter from '@/components/TypeWriter';
import { Dissipate } from '@/components/Dissipate';
import ImageResultGrid from '../ImageResultGrid';
import type { AiTask } from '@/types/ai';
import type { BatchProgress } from './constants';
import type { CompletedImage } from './useBatchImageGeneration';

const { Text } = Typography;

interface ImageResultPanelProps {
  activeTask: AiTask | null;
  batchProgress: BatchProgress | null;
  batchRunning: boolean;
  completedImages: CompletedImage[];
  autoSaveToAssets: boolean;
  prompt: string;
}

const ImageResultPanel: React.FC<ImageResultPanelProps> = ({
  activeTask,
  batchProgress,
  batchRunning,
  completedImages,
  autoSaveToAssets,
  prompt,
}) => {
  const taskInProgress = activeTask && activeTask.status !== 'completed' && activeTask.status !== 'failed';

  return (
    <Col xs={24} lg={14}>
      <Card title={<TypeWriter text="生成结果" speed={50} delay={200} />}>
        {batchProgress && (
          <div style={{ marginBottom: 16, padding: 12, background: 'var(--card-bg, #FAF9F7)', borderRadius: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <Text strong>
                批量进度 {batchProgress.completed}/{batchProgress.total}
              </Text>
              <Space size={8}>
                <Tag color="success" icon={<CheckCircleOutlined />}>成功 {batchProgress.succeeded}</Tag>
                {batchProgress.failed > 0 && <Tag color="error">失败 {batchProgress.failed}</Tag>}
              </Space>
            </div>
            <Progress
              percent={batchProgress.total === 0 ? 0 : Math.round((batchProgress.completed / batchProgress.total) * 100)}
              status={batchRunning ? 'active' : batchProgress.failed > 0 ? 'exception' : 'success'}
            />
            {batchProgress.currentCombo && batchRunning && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                正在生成：{batchProgress.currentCombo}
              </Text>
            )}
          </div>
        )}
        {taskInProgress && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '40px 20px', gap: 16 }}>
            <div style={{ width: 180, height: 180, position: 'relative' }}>
              <Dissipate variation={1} shapeSize={1.2} roundness={0.4} borderSize={0.05} circleSize={0.3} circleEdge={0.5} />
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>AI 正在生成图片，请稍候...</div>
          </div>
        )}
        {completedImages.length === 0 && !activeTask && !batchProgress && (
          <div className="empty-state-text" style={{ textAlign: 'center', padding: 60 }}>
            选择生成模式，输入提示词开始生成图片
          </div>
        )}
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          {completedImages.map((item, index) => (
            <div key={item.task.id || index}>
              {item.comboLabel && (
                <div style={{ marginBottom: 4, fontSize: 12, color: 'var(--text-tertiary)' }}>
                  组合：{item.comboLabel}
                </div>
              )}
              <ImageResultGrid
                results={[item.result]}
                autoSave={autoSaveToAssets}
                prompt={prompt}
                task={item.task}
              />
            </div>
          ))}
        </Space>
      </Card>
    </Col>
  );
};

export default ImageResultPanel;
