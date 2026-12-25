import React, { useState } from 'react';
import { ThumbsUp, ThumbsDown } from 'lucide-react';
import type { FeedbackType } from './types';

/**
 * 任务16：用户反馈学习
 *
 * 设计意图：每条助手回复下方提供点赞/点踩按钮，
 * 点踩后展开反馈输入框，反馈数据通过 onSubmit 发送到后端用于强化学习。
 *
 * 视觉：无边框图标按钮，悬停极轻微背景（规范 7.1）
 */
interface FeedbackButtonsProps {
    /** 当前消息索引，用于唯一标识反馈对象 */
    messageIndex: number;
    /** 用户原问题 */
    userContent: string;
    /** 助手回答 */
    assistantContent: string;
    /** 反馈提交回调（由 useChatEngine 注入，负责持久化与上报） */
    onSubmit: (payload: {
        messageId: number;
        type: FeedbackType;
        comment?: string;
        userContent: string;
        assistantContent: string;
        timestamp: number;
    }) => void;
}

const FeedbackButtons: React.FC<FeedbackButtonsProps> = ({
    messageIndex,
    userContent,
    assistantContent,
    onSubmit,
}) => {
    const [active, setActive] = useState<FeedbackType | null>(null);
    const [showComment, setShowComment] = useState(false);
    const [comment, setComment] = useState('');

    const handleClick = (type: FeedbackType): void => {
        if (active === type) {
            // 再次点击取消
            setActive(null);
            setShowComment(false);
            return;
        }
        setActive(type);
        if (type === 'down') {
            setShowComment(true);
        } else {
            setShowComment(false);
        }
        onSubmit({
            messageId: messageIndex,
            type,
            userContent,
            assistantContent,
            timestamp: Date.now(),
        });
    };

    const handleCommentSubmit = (): void => {
        if (!comment.trim() || !active) return;
        onSubmit({
            messageId: messageIndex,
            type: active,
            comment: comment.trim(),
            userContent,
            assistantContent,
            timestamp: Date.now(),
        });
        setComment('');
        setShowComment(false);
    };

    return (
        <div className="sprite-feedback-row">
            <button
                type="button"
                className={`sprite-feedback-btn is-up ${active === 'up' ? 'is-active' : ''}`}
                onClick={() => handleClick('up')}
                aria-label="赞"
                aria-pressed={active === 'up'}
                title="回答有用"
            >
                <ThumbsUp size={14} strokeWidth={1.75} />
            </button>
            <button
                type="button"
                className={`sprite-feedback-btn is-down ${active === 'down' ? 'is-active' : ''}`}
                onClick={() => handleClick('down')}
                aria-label="踩"
                aria-pressed={active === 'down'}
                title="回答有待改进"
            >
                <ThumbsDown size={14} strokeWidth={1.75} />
            </button>
            {showComment && (
                <div style={{ flexBasis: '100%', marginTop: 4 }}>
                    <textarea
                        className="sprite-feedback-comment"
                        placeholder="请告诉我哪里做得不好，我会持续学习改进..."
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        rows={2}
                        onBlur={handleCommentSubmit}
                        autoFocus
                    />
                </div>
            )}
        </div>
    );
};

export default FeedbackButtons;
