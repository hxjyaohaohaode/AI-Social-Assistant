import { useState, useCallback } from 'react';
import type { AssistantStep, IntentRecognition, CapabilityCategory } from './types';

/**
 * 任务9：状态机步骤管理 Hook
 *
 * 设计意图：根据意图识别结果构建执行步骤序列，
 * 并提供推进步骤的能力。从 useChatEngine 拆分以控制文件长度。
 */

/** 各能力类别对应的执行步骤标签 */
const STEP_LABELS: Record<CapabilityCategory, string[]> = {
    query: ['理解需求', '检索知识', '查询数据', '生成回答', '验证准确性'],
    create: ['理解需求', '检索模板', '生成内容', '校对质量'],
    operate: ['理解需求', '校验权限', '执行操作', '反馈结果'],
    analyze: ['理解需求', '获取数据', '分析建模', '生成洞察', '验证结论'],
};

export const useStepManager = () => {
    const [currentSteps, setCurrentSteps] = useState<AssistantStep[]>([]);

    /** 根据意图构建步骤序列，第一步为 active */
    const buildSteps = useCallback((intent: IntentRecognition): AssistantStep[] => {
        const labels = STEP_LABELS[intent.category];
        return labels.map((label, idx) => ({
            id: `step-${idx}`,
            label,
            status: idx === 0 ? ('active' as const) : ('pending' as const),
        }));
    }, []);

    /** 设置当前步骤序列 */
    const setSteps = useCallback((steps: AssistantStep[]): void => {
        setCurrentSteps(steps);
    }, []);

    /** 推进步骤：stepIdx 之前为 done，stepIdx 为 active，之后为 pending */
    const advanceStep = useCallback((stepIdx: number): void => {
        setCurrentSteps((prev) =>
            prev.map((s, idx) => ({
                ...s,
                status: idx < stepIdx ? 'done' : idx === stepIdx ? 'active' : 'pending',
            })),
        );
    }, []);

    /** 清空步骤 */
    const clearSteps = useCallback((): void => {
        setCurrentSteps([]);
    }, []);

    return {
        currentSteps,
        buildSteps,
        setSteps,
        advanceStep,
        clearSteps,
    };
};
