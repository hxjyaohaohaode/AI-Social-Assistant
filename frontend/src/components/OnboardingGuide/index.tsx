import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Button, Space } from 'antd';
import { ApiOutlined, LinkOutlined, EditOutlined, RocketOutlined } from '@ant-design/icons';

interface Step {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: { label: string; path: string };
}

const steps: Step[] = [
  {
    icon: <ApiOutlined style={{ fontSize: 48, color: 'var(--primary-color)' }} />,
    title: '配置AI模型密钥',
    description:
      '在使用AI生成内容之前，需要先配置至少一个AI模型的API密钥。系统支持DeepSeek、可灵AI、即梦AI、通义万相等多个AI服务。每个服务都有对应的获取指引。',
    action: { label: '去配置密钥', path: '/settings/api-keys' },
  },
  {
    icon: <LinkOutlined style={{ fontSize: 48, color: 'var(--accent-green)' }} />,
    title: '绑定你的平台账号',
    description:
      '将你的抖音、小红书、视频号账号绑定到系统。绑定后系统可以自动发布内容、拉取数据、管理评论。支持OAuth授权和Cookie绑定两种方式。',
    action: { label: '去绑定账号', path: '/settings/platform' },
  },
  {
    icon: <EditOutlined style={{ fontSize: 48, color: 'var(--accent-purple)' }} />,
    title: '开始AI创作',
    description:
      '配好密钥和账号后，就可以开始使用AI创作内容了！AI会自动分析行业爆款，帮你生成文案、图片、视频，并智能排期发布到你的矩阵账号。',
    action: { label: '开始创作', path: '/content/create' },
  },
];

const OnboardingGuide: React.FC = () => {
  const [step, setStep] = useState(0);
  const [visible, setVisible] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const completed = localStorage.getItem('onboarding_completed');
    if (!completed) {
      // 尊重 prefers-reduced-motion：降级时缩短延迟
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      const delay = mq.matches ? 100 : 800;
      const timer = setTimeout(() => setVisible(true), delay);
      return () => clearTimeout(timer);
    }
  }, []);

  if (!visible) return null;

  const currentStep = steps[step];
  const isLastStep = step === steps.length - 1;

  const handleNext = () => {
    if (step < steps.length - 1) {
      setStep(step + 1);
    } else {
      handleComplete();
    }
  };

  const handleAction = () => {
    if (currentStep.action) {
      navigate(currentStep.action.path);
    }
    handleNext();
  };

  const handleComplete = () => {
    localStorage.setItem('onboarding_completed', 'true');
    setVisible(false);
  };

  const handleSkip = () => {
    localStorage.setItem('onboarding_completed', 'true');
    setVisible(false);
  };

  return createPortal(
    <>
      <div className="onboarding-overlay" />
      <div
        className="onboarding-card"
        style={{ top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}
      >
        <div style={{ textAlign: 'center', marginBottom: 16 }}>{currentStep.icon}</div>
        <h4 style={{ textAlign: 'center' }}>{currentStep.title}</h4>
        <p style={{ textAlign: 'center' }}>{currentStep.description}</p>

        <div className="step-indicator" style={{ justifyContent: 'center' }}>
          {steps.map((_, i) => (
            <div key={i} className={`step-dot${i === step ? ' active' : ''}`} />
          ))}
        </div>

        <div className="action-buttons">
          <Button type="text" size="small" onClick={handleSkip} style={{ color: 'var(--text-tertiary)' }}>
            跳过引导
          </Button>
          <Space>
            {currentStep.action && (
              <Button type="primary" size="middle" icon={<RocketOutlined />} onClick={handleAction}>
                {currentStep.action.label}
              </Button>
            )}
            {!currentStep.action && (
              <Button type="primary" size="middle" onClick={handleNext}>
                {isLastStep ? '开始使用' : '下一步'}
              </Button>
            )}
          </Space>
        </div>

        <div
          style={{
            textAlign: 'center',
            marginTop: 8,
            fontSize: 12,
            color: 'var(--text-tertiary)',
          }}
        >
          步骤 {step + 1} / {steps.length}
        </div>
      </div>
    </>,
    document.body,
  );
};

export default OnboardingGuide;
