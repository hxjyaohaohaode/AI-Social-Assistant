/**
 * 引导流程组件（Task 33 SubTask 33.5）
 *
 * 提供 4 步产品引导流程，每步展示一张引导插画 + 标题 + 描述。
 * 支持上一步/下一步/跳过/完成，使用 Spring 动画过渡。
 *
 * 设计遵循浅色配色 + 玻璃质感 + Spring 动画规范。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.5
 * 截止时间：2026-07-16
 */
import React, { useState, useEffect } from 'react';
import { Modal, Button } from 'antd';
import { ChevronLeft, ChevronRight, Check } from 'lucide-react';
import {
  onboardingMap,
  type OnboardingType,
} from '@/assets/onboarding';

export interface OnboardingStep {
  /** 步骤类型 */
  type: OnboardingType;
  /** 步骤标题 */
  title: string;
  /** 步骤描述 */
  description: string;
}

const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    type: 'create',
    title: '采集热点，AI 创作',
    description: '一键采集全网热点，AI 自动生成图片、视频、文案，让创作效率提升 10 倍。',
  },
  {
    type: 'publish',
    title: '多平台矩阵分发',
    description: '一次创作，多平台同步发布。智能排期 + 分级审核，让内容触达更广。',
  },
  {
    type: 'analyze',
    title: '多维度数据分析',
    description: '播放、互动、粉丝、ROI 全维度数据看板，AI 洞察辅助决策优化。',
  },
  {
    type: 'assistant',
    title: '智能助手全程陪伴',
    description: '多轮对话、任务分解、自动执行。从查数据到发内容，一句话搞定。',
  },
];

export interface OnboardingTourProps {
  /** 是否可见 */
  open: boolean;
  /** 关闭回调（含跳过与完成） */
  onClose: () => void;
  /** 完成回调（可选，默认调用 onClose） */
  onFinish?: () => void;
}

const OnboardingTour: React.FC<OnboardingTourProps> = ({
  open,
  onClose,
  onFinish,
}) => {
  const [currentStep, setCurrentStep] = useState(0);

  // 每次打开时重置到第一步
  useEffect(() => {
    if (open) {
      setCurrentStep(0);
    }
  }, [open]);

  const step = ONBOARDING_STEPS[currentStep];
  const Illustration = onboardingMap[step.type];
  const isLast = currentStep === ONBOARDING_STEPS.length - 1;

  const handleNext = () => {
    if (isLast) {
      if (onFinish) {
        onFinish();
      } else {
        onClose();
      }
    } else {
      setCurrentStep((prev) => prev + 1);
    }
  };

  const handlePrev = () => {
    if (currentStep > 0) {
      setCurrentStep((prev) => prev - 1);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={520}
      closable={false}
      maskClosable={false}
      styles={{
        body: { padding: '40px 32px 24px' },
      }}
    >
      {/* 引导插画 */}
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 24 }}>
        <Illustration size={200} />
      </div>

      {/* 步骤标题与描述 */}
      <div style={{ textAlign: 'center', marginBottom: 32 }}>
        <h2 style={{ fontSize: 22, fontWeight: 600, color: '#1A1A1E', marginBottom: 12, lineHeight: 1.3 }}>
          {step.title}
        </h2>
        <p style={{ fontSize: 14, color: '#6B6A66', lineHeight: 1.6, margin: 0, padding: '0 16px' }}>
          {step.description}
        </p>
      </div>

      {/* 步骤指示器 */}
      <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginBottom: 24 }}>
        {ONBOARDING_STEPS.map((_, idx) => (
          <div
            key={idx}
            style={{
              width: idx === currentStep ? 24 : 8,
              height: 8,
              borderRadius: 4,
              background: idx === currentStep ? '#4A6FA5' : '#E8E7E3',
              transition: 'all 0.25s cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          />
        ))}
      </div>

      {/* 操作按钮 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Button
          type="text"
          onClick={onClose}
          style={{ color: '#8E8D89', fontSize: 13 }}
        >
          跳过引导
        </Button>
        <div style={{ display: 'flex', gap: 8 }}>
          {currentStep > 0 && (
            <Button
              onClick={handlePrev}
              icon={<ChevronLeft size={16} />}
              style={{ borderRadius: 8 }}
            >
              上一步
            </Button>
          )}
          <Button
            type="primary"
            onClick={handleNext}
            style={{ borderRadius: 8, minWidth: 96 }}
            icon={isLast ? <Check size={16} /> : <ChevronRight size={16} />}
            iconPosition="end"
          >
            {isLast ? '开始使用' : '下一步'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export default OnboardingTour;
