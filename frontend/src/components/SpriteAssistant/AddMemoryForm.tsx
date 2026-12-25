import React from 'react';
import { type MemoryType } from './constants';

/**
 * 添加记忆表单（从 MemoryPanel.tsx 抽离）
 *
 * 设计规范合规：
 * - 极轻微半透明背景（rgba(74,111,165,0.04)）
 * - 透明边框（rgba(74,111,165,0.1) 符合 10-20% 不透明度规范）
 * - Spring 动画过渡
 * - 浅色基底输入框
 */
interface AddMemoryFormProps {
    content: string;
    memoryType: MemoryType;
    onContentChange: (value: string) => void;
    onTypeChange: (value: MemoryType) => void;
    onSubmit: () => void;
}

const AddMemoryForm: React.FC<AddMemoryFormProps> = ({
    content,
    memoryType,
    onContentChange,
    onTypeChange,
    onSubmit,
}) => {
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 8, background: 'rgba(74,111,165,0.04)', borderRadius: 8 }}>
            <textarea
                value={content}
                onChange={(e) => onContentChange(e.target.value)}
                placeholder="输入要记住的内容..."
                rows={2}
                style={{
                    border: '1px solid rgba(74,111,165,0.1)',
                    borderRadius: 6,
                    padding: '6px 8px',
                    fontSize: 12,
                    background: 'rgba(255,255,255,0.5)',
                    outline: 'none',
                    resize: 'none',
                }}
            />
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <select
                    value={memoryType}
                    onChange={(e) => onTypeChange(e.target.value as MemoryType)}
                    style={{ fontSize: 11, border: '1px solid rgba(74,111,165,0.1)', borderRadius: 6, padding: '4px 6px', background: 'rgba(255,255,255,0.5)' }}
                >
                    <option value="preference">偏好</option>
                    <option value="decision">决策</option>
                    <option value="summary">摘要</option>
                    <option value="fact">技能</option>
                    <option value="general">通用</option>
                </select>
                <button
                    type="button"
                    onClick={onSubmit}
                    style={{
                        flex: 1,
                        border: 'none',
                        background: 'var(--sprite-primary, #4A6FA5)',
                        color: '#FAF9F7',
                        borderRadius: 6,
                        padding: '6px',
                        fontSize: 11,
                        cursor: 'pointer',
                    }}
                >
                    保存
                </button>
            </div>
        </div>
    );
};

export default AddMemoryForm;
