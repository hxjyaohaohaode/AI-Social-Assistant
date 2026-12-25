import { useState, useCallback, useEffect } from 'react';
import { STORAGE_KEYS, safeReadJSON, safeWriteJSON } from './constants';
import { getPersonality, DEFAULT_PERSONALITY } from './personalities';
import type { PersonalityType, Personality } from './personalities';

/**
 * Task 23.2: 人格状态管理 Hook
 *
 * 设计意图：
 * - 人格偏好持久化到 localStorage（key: sprite-current-personality）
 * - 切换时即时更新 systemPrompt，供 chatEngine 注入 LLM
 * - 暴露 currentPersonality 对象（含完整定义），减少调用方查找
 * - 读取时容错：无效值回退到默认人格
 */
export interface UsePersonalityReturn {
    /** 当前人格类型 */
    personalityType: PersonalityType;
    /** 当前人格完整定义 */
    personality: Personality;
    /** 当前 systemPrompt（切换后即时更新） */
    systemPrompt: string;
    /** 切换人格 */
    setPersonality: (type: PersonalityType) => void;
}

/** 从 localStorage 读取人格类型，无效时回退默认 */
function readStoredPersonality(): PersonalityType {
    const stored = safeReadJSON<string>(STORAGE_KEYS.personality, DEFAULT_PERSONALITY);
    const validTypes: PersonalityType[] = [
        'professional_consultant',
        'lively_partner',
        'rigorous_analyst',
        'creative_mentor',
    ];
    if (validTypes.includes(stored as PersonalityType)) {
        return stored as PersonalityType;
    }
    return DEFAULT_PERSONALITY;
}

export const usePersonality = (): UsePersonalityReturn => {
    const [personalityType, setPersonalityType] = useState<PersonalityType>(() =>
        readStoredPersonality(),
    );

    const personality = getPersonality(personalityType);

    // 人格切换：更新状态 + 持久化
    const setPersonality = useCallback((type: PersonalityType) => {
        setPersonalityType(type);
        safeWriteJSON(STORAGE_KEYS.personality, type);
    }, []);

    // 跨标签页同步人格偏好
    useEffect(() => {
        const handler = (e: StorageEvent) => {
            if (e.key === STORAGE_KEYS.personality && e.newValue) {
                try {
                    const parsed = JSON.parse(e.newValue) as PersonalityType;
                    setPersonalityType(parsed);
                } catch {
                    // 忽略解析失败
                }
            }
        };
        window.addEventListener('storage', handler);
        return () => window.removeEventListener('storage', handler);
    }, []);

    return {
        personalityType,
        personality,
        systemPrompt: personality.systemPrompt,
        setPersonality,
    };
};
