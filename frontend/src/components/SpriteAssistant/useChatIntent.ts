import { useCallback } from 'react';
import { CAPABILITY_MATRIX, CATEGORY_LABELS } from './constants';
import type { IntentRecognition, CapabilityItem } from './types';

/**
 * 任务12 + 任务13：意图识别路由
 *
 * 设计意图：
 * - 基于本地关键词匹配，识别用户输入对应的能力类别与子能力
 * - 多个能力命中时，置信度分散 → 触发澄清（任务13）
 * - 单一命中且关键词命中数高 → 直接路由（任务12）
 *
 * 这是纯本地启发式识别，仅用于 UI 指示与路由提示，
 * 真正的语义理解仍由后端 LLM 完成。
 */
export const useChatIntent = () => {
    const recognize = useCallback((text: string): IntentRecognition | null => {
        if (!text.trim()) return null;
        const lower = text.toLowerCase();

        // 统计每项能力的命中关键词数
        const hits: Array<{ item: CapabilityItem; count: number }> = [];
        CAPABILITY_MATRIX.forEach((item) => {
            let count = 0;
            item.keywords.forEach((kw) => {
                if (lower.includes(kw.toLowerCase())) count += 1;
            });
            if (count > 0) hits.push({ item, count });
        });

        if (hits.length === 0) {
            return {
                category: 'query',
                subLabel: '通用查询',
                confidence: 0.3,
                needsClarification: false,
                clarificationOptions: [],
            };
        }

        // 按命中数降序
        hits.sort((a, b) => b.count - a.count);
        const top = hits[0];
        const second = hits[1];

        // 如果第二名命中数与第一名相同 → 需要澄清
        if (second && second.count === top.count) {
            const options = hits
                .filter((h) => h.count === top.count)
                .slice(0, 4)
                .map((h) => ({ id: h.item.id, label: h.item.label }));
            return {
                category: top.item.category,
                subLabel: CATEGORY_LABELS[top.item.category],
                confidence: 0.5,
                needsClarification: true,
                clarificationOptions: options.map((o) => o.label),
            };
        }

        // 单一最高命中
        const confidence = Math.min(0.95, 0.5 + top.count * 0.15);
        return {
            category: top.item.category,
            subLabel: top.item.label,
            confidence,
            needsClarification: false,
            clarificationOptions: [],
        };
    }, []);

    return { recognize };
};
