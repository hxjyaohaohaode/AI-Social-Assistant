import {
  Children,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import './Stepper.less';

/**
 * Stepper —— 分步填写组件（源文档 37 TS 化 + 浅色化）
 *
 * 设计要点：
 * 1. 保留源组件全部能力：renderStepIndicator 自定义指示器、
 *    back/nextButtonProps 透传、disableStepIndicators、完成回调等。
 * 2. 圆形指示器颜色按浅色宪法重调：
 *    inactive 燕麦白底+次文字 / active 浅光韵底+主色 / complete 主色底+米白勾。
 * 3. 保留源组件精致的 pathLength 勾选动画与方向感知的滑动切换（spring 物理曲线）。
 * 4. reduce-motion：motion 自动降级 transform/opacity 动画，CSS 兜底禁用位移。
 */

export interface StepIndicatorRenderArgs {
  step: number;
  currentStep: number;
  onStepClick: (step: number) => void;
}

export interface StepperProps {
  /** Step 组件集合（或任意自定义内容） */
  children: ReactNode;
  /** 初始展示的步骤序号（1-based），默认 1 */
  initialStep?: number;
  /** 步骤变化回调 */
  onStepChange?: (step: number) => void;
  /** 最后一步点击完成后回调 */
  onFinalStepCompleted?: () => void;
  /** 步骤指示器容器附加类名 */
  stepCircleContainerClassName?: string;
  /** 指示器行附加类名 */
  stepContainerClassName?: string;
  /** 步骤内容区附加类名 */
  contentClassName?: string;
  /** 底部按钮区附加类名 */
  footerClassName?: string;
  /** 透传给返回按钮的 props */
  backButtonProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  /** 透传给下一步/完成按钮的 props */
  nextButtonProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  /** 返回按钮文案，默认「上一步」 */
  backButtonText?: string;
  /** 下一步按钮文案，默认「继续」 */
  nextButtonText?: string;
  /** 禁用指示器点击跳转 */
  disableStepIndicators?: boolean;
  /** 自定义步骤指示器渲染 */
  renderStepIndicator?: (args: StepIndicatorRenderArgs) => ReactNode;
}

/** 完成态勾选动画路径（保留源组件的 pathLength 逐段绘制动画） */
const CheckPath = () => (
  <svg
    className="bits-stepper__check"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.5}
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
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

type IndicatorStatus = 'active' | 'inactive' | 'complete';

const StepIndicator = ({
  step,
  currentStep,
  disableStepIndicators,
  onClickStep,
}: {
  step: number;
  currentStep: number;
  disableStepIndicators: boolean;
  onClickStep: (step: number) => void;
}) => {
  const status: IndicatorStatus =
    currentStep === step ? 'active' : currentStep < step ? 'inactive' : 'complete';

  const handleClick = (): void => {
    if (step !== currentStep && !disableStepIndicators) onClickStep(step);
  };

  return (
    <motion.div
      onClick={handleClick}
      className="bits-stepper__indicator"
      style={disableStepIndicators ? { pointerEvents: 'none', opacity: 0.5 } : undefined}
      animate={status}
      initial={false}
      whileHover={disableStepIndicators ? undefined : { scale: 1.06 }}
    >
      <motion.div
        variants={{
          // 浅色宪法：inactive 燕麦白底+次文字 / active 光韵底+主色 / complete 主色底+米白
          inactive: { scale: 1, backgroundColor: '#F5F3EF', color: '#8E8D89' },
          active: { scale: 1, backgroundColor: 'rgba(166, 200, 255, 0.30)', color: '#4A6FA5' },
          complete: { scale: 1, backgroundColor: '#4A6FA5', color: '#FAF9F7' },
        }}
        transition={{ type: 'spring', stiffness: 400, damping: 28 }}
        className="bits-stepper__indicator-inner"
      >
        {status === 'complete' ? (
          <CheckPath />
        ) : status === 'active' ? (
          <div className="bits-stepper__active-dot" />
        ) : (
          <span className="bits-stepper__number">{step}</span>
        )}
      </motion.div>
    </motion.div>
  );
};

const StepConnector = ({ isComplete }: { isComplete: boolean }) => (
  <div className="bits-stepper__connector">
    <motion.div
      className="bits-stepper__connector-inner"
      variants={{
        incomplete: { width: '0%', backgroundColor: 'rgba(166, 200, 255, 0)' },
        complete: { width: '100%', backgroundColor: '#4A6FA5' },
      }}
      initial={false}
      animate={isComplete ? 'complete' : 'incomplete'}
      transition={{ type: 'spring', stiffness: 300, damping: 30 }}
    />
  </div>
);

/** 滑动切换变体：方向感知（enter/exit 随 direction 翻转） */
const slideVariants = {
  enter: (dir: number): { x: string; opacity: number } => ({
    x: dir >= 0 ? '-100%' : '100%',
    opacity: 0,
  }),
  center: { x: '0%', opacity: 1 },
  exit: (dir: number): { x: string; opacity: number } => ({
    x: dir >= 0 ? '50%' : '-50%',
    opacity: 0,
  }),
};

const SlideTransition = ({
  children,
  direction,
  onHeightReady,
}: {
  children: ReactNode;
  direction: number;
  onHeightReady: (h: number) => void;
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (containerRef.current) onHeightReady(containerRef.current.offsetHeight);
  }, [children, onHeightReady]);

  return (
    <motion.div
      ref={containerRef}
      custom={direction}
      variants={slideVariants}
      initial="enter"
      animate="center"
      exit="exit"
      transition={{ type: 'spring', stiffness: 300, damping: 30 }}
      className="bits-stepper__slide"
    >
      {children}
    </motion.div>
  );
};

const StepContentWrapper = ({
  isCompleted,
  currentStep,
  direction,
  children,
  className,
}: {
  isCompleted: boolean;
  currentStep: number;
  direction: number;
  children: ReactNode;
  className?: string;
}) => {
  const [parentHeight, setParentHeight] = useState<number>(0);

  return (
    <motion.div
      className={className}
      style={{ position: 'relative', overflow: 'hidden' }}
      animate={{ height: isCompleted ? 0 : parentHeight }}
      transition={{ type: 'spring', stiffness: 300, damping: 30 }}
    >
      <AnimatePresence initial={false} mode="sync" custom={direction}>
        {!isCompleted && (
          <SlideTransition
            key={currentStep}
            direction={direction}
            onHeightReady={setParentHeight}
          >
            {children}
          </SlideTransition>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

/** Step —— 单步内容容器 */
export const Step = ({ children }: { children: ReactNode }) => (
  <div className="bits-stepper__step">{children}</div>
);

const Stepper = ({
  children,
  initialStep = 1,
  onStepChange,
  onFinalStepCompleted,
  stepCircleContainerClassName = '',
  stepContainerClassName = '',
  contentClassName = '',
  footerClassName = '',
  backButtonProps,
  nextButtonProps,
  backButtonText = '上一步',
  nextButtonText = '继续',
  disableStepIndicators = false,
  renderStepIndicator,
}: StepperProps) => {
  const [currentStep, setCurrentStep] = useState<number>(initialStep);
  const [direction, setDirection] = useState<number>(0);
  const stepsArray = Children.toArray(children);
  const totalSteps = stepsArray.length;
  const isCompleted = currentStep > totalSteps;
  const isLastStep = currentStep === totalSteps;

  const updateStep = (newStep: number): void => {
    setCurrentStep(newStep);
    if (newStep > totalSteps) {
      onFinalStepCompleted?.();
    } else {
      onStepChange?.(newStep);
    }
  };

  const handleBack = (): void => {
    if (currentStep > 1) {
      setDirection(-1);
      updateStep(currentStep - 1);
    }
  };

  const handleNext = (): void => {
    if (!isLastStep) {
      setDirection(1);
      updateStep(currentStep + 1);
    }
  };

  const handleComplete = (): void => {
    setDirection(1);
    updateStep(totalSteps + 1);
  };

  const handleStepClick = (clicked: number): void => {
    setDirection(clicked > currentStep ? 1 : -1);
    updateStep(clicked);
  };

  return (
    <div className="bits-stepper">
      <div className={`bits-stepper__container ${stepCircleContainerClassName}`}>
        <div className={`bits-stepper__row ${stepContainerClassName}`}>
          {stepsArray.map((_, index) => {
            const stepNumber = index + 1;
            const isNotLastStep = index < totalSteps - 1;
            return (
              <div key={stepNumber} className="bits-stepper__cell">
                {renderStepIndicator ? (
                  renderStepIndicator({
                    step: stepNumber,
                    currentStep,
                    onStepClick: handleStepClick,
                  })
                ) : (
                  <StepIndicator
                    step={stepNumber}
                    disableStepIndicators={disableStepIndicators}
                    currentStep={currentStep}
                    onClickStep={handleStepClick}
                  />
                )}
                {isNotLastStep && <StepConnector isComplete={currentStep > stepNumber} />}
              </div>
            );
          })}
        </div>

        <StepContentWrapper
          isCompleted={isCompleted}
          currentStep={currentStep}
          direction={direction}
          className={`bits-stepper__content ${contentClassName}`}
        >
          {stepsArray[currentStep - 1]}
        </StepContentWrapper>

        {!isCompleted && (
          <div className={`bits-stepper__footer ${footerClassName}`}>
            <div className={`bits-stepper__nav ${currentStep !== 1 ? 'spread' : 'end'}`}>
              {currentStep !== 1 && (
                <button
                  type="button"
                  onClick={handleBack}
                  className="bits-stepper__back"
                  {...backButtonProps}
                >
                  {backButtonText}
                </button>
              )}
              <button
                type="button"
                onClick={isLastStep ? handleComplete : handleNext}
                className="bits-stepper__next"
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

export { Stepper };
export default Stepper;
