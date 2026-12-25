import React, { useState, Children, useRef, useLayoutEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import './InputField.css';

export interface InputFieldProps {
    children: React.ReactNode;
    initialStep?: number;
    onStepChange?: (step: number) => void;
    onFinalStepCompleted?: () => void;
    stepCircleContainerClassName?: string;
    stepContainerClassName?: string;
    contentClassName?: string;
    footerClassName?: string;
    backButtonProps?: React.ButtonHTMLAttributes<HTMLButtonElement>;
    nextButtonProps?: React.ButtonHTMLAttributes<HTMLButtonElement>;
    backButtonText?: string;
    nextButtonText?: string;
    disableStepIndicators?: boolean;
}

const stepVariants = {
    enter: (dir: number) => ({
        x: dir >= 0 ? '-100%' : '100%',
        opacity: 0,
    }),
    center: {
        x: '0%',
        opacity: 1,
    },
    exit: (dir: number) => ({
        x: dir >= 0 ? '50%' : '-50%',
        opacity: 0,
    }),
};

function StepIndicator({
    step,
    currentStep,
    onClickStep,
    disableStepIndicators,
}: {
    step: number;
    currentStep: number;
    onClickStep: (step: number) => void;
    disableStepIndicators: boolean;
}) {
    const status = currentStep === step ? 'active' : currentStep < step ? 'inactive' : 'complete';

    const handleClick = () => {
        if (step !== currentStep && !disableStepIndicators) onClickStep(step);
    };

    return (
        <motion.div
            onClick={handleClick}
            className="step-indicator"
            style={disableStepIndicators ? { pointerEvents: 'none', opacity: 0.5 } : {}}
            animate={status}
            initial={false}
        >
            <motion.div
                variants={{
                    inactive: { scale: 1, backgroundColor: '#1A1A1E', color: '#8E8D89' },
                    active: { scale: 1, backgroundColor: '#4A6FA5', color: '#4A6FA5' },
                    complete: { scale: 1, backgroundColor: '#3D7A6E', color: '#3D7A6E' },
                }}
                transition={{ duration: 0.3 }}
                className="step-indicator-inner"
            >
                {status === 'complete' ? (
                    <CheckIcon className="check-icon" />
                ) : status === 'active' ? (
                    <div className="active-dot" />
                ) : (
                    <span className="step-number">{step}</span>
                )}
            </motion.div>
        </motion.div>
    );
}

function StepConnector({ isComplete }: { isComplete: boolean }) {
    const lineVariants = {
        incomplete: { width: 0, backgroundColor: 'transparent' },
        complete: { width: '100%', backgroundColor: '#3D7A6E' },
    };

    return (
        <div className="step-connector">
            <motion.div
                className="step-connector-inner"
                variants={lineVariants}
                initial={false}
                animate={isComplete ? 'complete' : 'incomplete'}
                transition={{ duration: 0.4 }}
            />
        </div>
    );
}

function CheckIcon(props: React.SVGProps<SVGSVGElement>) {
    return (
        <svg {...props} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <motion.path
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ delay: 0.1, type: 'tween', ease: 'easeOut', duration: 0.3 }}
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M5 13l4 4L19 7"
            />
        </svg>
    );
}

function SlideTransition({
    children,
    direction,
    onHeightReady,
}: {
    children: React.ReactNode;
    direction: number;
    onHeightReady: (h: number) => void;
}) {
    const containerRef = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        if (containerRef.current) onHeightReady(containerRef.current.offsetHeight);
    }, [children, onHeightReady]);

    return (
        <motion.div
            ref={containerRef}
            custom={direction}
            variants={stepVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.4 }}
            style={{ position: 'absolute', left: 0, right: 0, top: 0 }}
        >
            {children}
        </motion.div>
    );
}

function StepContentWrapper({
    isCompleted,
    currentStep,
    direction,
    children,
    className,
}: {
    isCompleted: boolean;
    currentStep: number;
    direction: number;
    children: React.ReactNode;
    className: string;
}) {
    const [parentHeight, setParentHeight] = useState(0);

    return (
        <motion.div
            className={className}
            style={{ position: 'relative', overflow: 'hidden' }}
            animate={{ height: isCompleted ? 0 : parentHeight }}
            transition={{ type: 'spring', duration: 0.4 }}
        >
            <AnimatePresence initial={false} mode="sync" custom={direction}>
                {!isCompleted && (
                    <SlideTransition key={currentStep} direction={direction} onHeightReady={setParentHeight}>
                        {children}
                    </SlideTransition>
                )}
            </AnimatePresence>
        </motion.div>
    );
}

/**
 * 步骤填写框组件
 *
 * 基于 motion 的分步表单，支持前进/后退/完成，带步骤指示器与连接线。
 * 改造点：
 * - 颜色系统全面适配浅色主题（原版使用 #5227FF 纯硬紫色）
 *   - inactive: #1A1A1E 深石墨 / #8E8D89 中灰文字
 *   - active: #4A6FA5 主色
 *   - complete: #3D7A6E 成功色
 * - 尊重 prefers-reduced-motion（motion 自动降级）
 *
 * 设计规范引用：
 * - 6.2 Spring 物理动画：motion 的 spring 过渡
 * - 9.2 情感化设计：完成时的勾选动画传递仪式感
 */
const InputField: React.FC<InputFieldProps> = ({
    children,
    initialStep = 1,
    onStepChange = () => { },
    onFinalStepCompleted = () => { },
    stepCircleContainerClassName = '',
    stepContainerClassName = '',
    contentClassName = '',
    footerClassName = '',
    backButtonProps = {},
    nextButtonProps = {},
    backButtonText = '上一步',
    nextButtonText = '继续',
    disableStepIndicators = false,
}) => {
    const [currentStep, setCurrentStep] = useState(initialStep);
    const [direction, setDirection] = useState(0);
    const stepsArray = Children.toArray(children);
    const totalSteps = stepsArray.length;
    const isCompleted = currentStep > totalSteps;
    const isLastStep = currentStep === totalSteps;

    const updateStep = (newStep: number) => {
        setCurrentStep(newStep);
        if (newStep > totalSteps) {
            onFinalStepCompleted();
        } else {
            onStepChange(newStep);
        }
    };

    const handleBack = () => {
        if (currentStep > 1) {
            setDirection(-1);
            updateStep(currentStep - 1);
        }
    };

    const handleNext = () => {
        if (!isLastStep) {
            setDirection(1);
            updateStep(currentStep + 1);
        }
    };

    const handleComplete = () => {
        setDirection(1);
        updateStep(totalSteps + 1);
    };

    return (
        <div className="outer-container">
            <div className={`step-circle-container ${stepCircleContainerClassName}`}>
                <div className={`step-indicator-row ${stepContainerClassName}`}>
                    {stepsArray.map((_, index) => {
                        const stepNumber = index + 1;
                        const isNotLastStep = index < totalSteps - 1;
                        return (
                            <React.Fragment key={stepNumber}>
                                <StepIndicator
                                    step={stepNumber}
                                    disableStepIndicators={disableStepIndicators}
                                    currentStep={currentStep}
                                    onClickStep={(clicked) => {
                                        setDirection(clicked > currentStep ? 1 : -1);
                                        updateStep(clicked);
                                    }}
                                />
                                {isNotLastStep && <StepConnector isComplete={currentStep > stepNumber} />}
                            </React.Fragment>
                        );
                    })}
                </div>

                <StepContentWrapper
                    isCompleted={isCompleted}
                    currentStep={currentStep}
                    direction={direction}
                    className={`step-content-default ${contentClassName}`}
                >
                    {/* 2026-08-25 修复：渲染全部步骤并以 display:none 隐藏非当前步。
                        此前仅挂载当前步（stepsArray[currentStep-1]），导致 antd Form
                        中已填写字段的实例随卸载注销——form.submit() 时 onFinish 的
                        values 只含当前注册字段，第一步的 title/contentType/platform
                        全部丢失，后端 400 "title should not be empty"（E2E 实测复现）。
                        保持挂载使字段始终注册，values 完整；display:none 不影响布局。 */}
                    <div style={{ position: 'relative' }}>
                        {stepsArray.map((stepNode, idx) => (
                            <div
                                key={`step-pane-${idx}`}
                                style={{ display: idx + 1 === currentStep ? undefined : 'none' }}
                            >
                                {stepNode}
                            </div>
                        ))}
                    </div>
                </StepContentWrapper>

                {!isCompleted && (
                    <div className={`footer-container ${footerClassName}`}>
                        <div className={`footer-nav ${currentStep !== 1 ? 'spread' : 'end'}`}>
                            {currentStep !== 1 && (
                                <button
                                    type="button"
                                    onClick={handleBack}
                                    className={`back-button ${currentStep === 1 ? 'inactive' : ''}`}
                                    {...backButtonProps}
                                >
                                    {backButtonText}
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={isLastStep ? handleComplete : handleNext}
                                className="next-button"
                                {...nextButtonProps}
                            >
                                {isLastStep ? '完成' : nextButtonText}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export interface StepProps {
    children: React.ReactNode;
}

export function Step({ children }: StepProps) {
    return <div className="step-default">{children}</div>;
}

export default InputField;
export { InputField };
