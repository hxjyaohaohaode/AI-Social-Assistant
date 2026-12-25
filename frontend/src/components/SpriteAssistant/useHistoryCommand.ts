import { useCallback } from 'react';
import { useSpriteStore } from '@/store/useSpriteStore';
import { HISTORY_LIMIT } from './constants';
import type { HistoryEntry } from './types';

/**
 * 任务17：历史回溯审计 Hook
 *
 * 设计意图：从 store 提取 user/assistant 配对消息，
 * 生成可读的历史摘要，注入到消息流中。
 * 从 useChatEngine 拆分以控制文件长度。
 */
export const useHistoryCommand = () => {
    const addMessage = useSpriteStore((s) => s.addMessage);

    const handleHistoryCommand = useCallback((): boolean => {
        const messages = useSpriteStore.getState().messages;
        const pairs: HistoryEntry[] = [];
        for (let i = 0; i < messages.length - 1 && pairs.length < HISTORY_LIMIT; i += 1) {
            if (messages[i].role === 'user' && messages[i + 1].role === 'assistant') {
                pairs.push({
                    id: `h-${i}`,
                    timestamp: Date.now() - i * 1000,
                    userContent: messages[i].content,
                    assistantContent: messages[i + 1].content.slice(0, 200),
                });
                i += 1;
            }
        }
        if (pairs.length === 0) {
            addMessage({ role: 'assistant', content: '当前没有历史对话记录。' });
            return true;
        }
        const lines = pairs.map(
            (p, idx) =>
                `**${idx + 1}. ${p.userContent.slice(0, 40)}${p.userContent.length > 40 ? '...' : ''}**\n> ${p.assistantContent.slice(0, 100)}${p.assistantContent.length > 100 ? '...' : ''}`,
        );
        addMessage({
            role: 'assistant',
            content: `最近 ${pairs.length} 轮对话历史：\n\n${lines.join('\n\n')}\n\n_输入对应序号可重新执行_`,
        });
        return true;
    }, [addMessage]);

    return { handleHistoryCommand };
};
