import React from 'react';
import { Steps, Progress } from 'antd';
import { CheckCircleOutlined, LoadingOutlined } from '@ant-design/icons';
import { MagicRing } from '@/components/MagicRing';

/**
 * AI 视频生成进度组件
 *
 * 设计意图：从主组件抽离生成进度展示逻辑，包含步骤指示器、进度条与装饰光环。
 * 装饰光环以低透明度背景传递"AI 正在运算"的科技感（内容即设计 1.1）。
 *
 * Props 设计：
 * - loading: 是否正在生成（控制步骤动画与进度条状态）
 * - result: 生成结果（存在时所有步骤标记为完成）
 * - currentStep: 当前步骤索引（0-3）
 */
interface GenerationProgressProps {
  loading: boolean;
  result: unknown;
  currentStep: number;
}

const GenerationProgress: React.FC<GenerationProgressProps> = ({ loading, result, currentStep }) => {
  if (!loading && !result) return null;

  const steps = [
    { title: 'AI 文案创作', icon: loading && currentStep < 1 ? <LoadingOutlined /> : <CheckCircleOutlined /> },
    { title: '分镜规划', icon: loading && currentStep < 2 ? (currentStep >= 1 ? <LoadingOutlined /> : null) : <CheckCircleOutlined /> },
    { title: '内容生成', icon: loading && currentStep < 3 ? (currentStep >= 2 ? <LoadingOutlined /> : null) : <CheckCircleOutlined /> },
    { title: '完成', icon: result ? <CheckCircleOutlined /> : null },
  ];

  return (
    <div style={{ padding: '16px 0' }}>
      <Steps
        current={currentStep}
        size="small"
        items={steps.map((s, i) => ({
          title: s.title,
          status: result ? 'finish' : i < currentStep ? 'finish' : i === currentStep ? 'process' : 'wait',
          icon: loading && i === currentStep ? <LoadingOutlined /> : s.icon,
        }))}
      />
      {loading && (
        <div style={{ textAlign: 'center', marginTop: 16, position: 'relative', minHeight: 120 }}>
          {/* MagicRing 装饰光环：低透明度背景，传递"AI 正在运算"的科技感（内容即设计 1.1） */}
          <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity: 0.2 }} aria-hidden="true">
            <MagicRing
              color="#4A6FA5"
              colorTwo="#7C6FB0"
              ringCount={4}
              speed={0.8}
              opacity={0.7}
              baseRadius={0.25}
              radiusStep={0.08}
              ringGap={1.2}
              lineThickness={1.5}
            />
          </div>
          <div style={{ position: 'relative', zIndex: 1 }}>
            <Progress percent={Math.min(currentStep * 33, 99)} status="active" strokeColor="#4A6FA5" />
            <div style={{ color: 'var(--text-secondary)', marginTop: 8 }}>
              {currentStep === 0 && '正在用 AI 创作视频文案...'}
              {currentStep === 1 && '正在规划分镜脚本...'}
              {currentStep === 2 && '正在生成图片和语音...'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default GenerationProgress;
