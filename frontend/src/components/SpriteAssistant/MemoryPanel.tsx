import React, { useState, useCallback, useEffect } from 'react';
import { Brain, Search, Plus, X } from 'lucide-react';
import { searchMemories, deleteMemory, addMemory } from '@/services/sprite-assistant';
import { readPrefersReducedMotion, type MemoryType } from './constants';
import MemoryItemCard, { type MemoryItem } from './MemoryItemCard';
import AddMemoryForm from './AddMemoryForm';

/**
 * Task 25.1/25.2: 记忆面板
 *
 * 设计意图：
 * - 展示助手检索到的相关记忆（mem0 长期记忆）
 * - 支持搜索 / 删除 / 添加记忆
 * - 让用户感知"助手记得我"，增强信任感
 *
 * 视觉（规范第 4.2 玻璃质感 + 第 7.1 无边框）：
 * - 容器：backdrop-filter blur(20px) + rgba(250,249,247,0.78)
 * - 圆角 12px，无可见边框
 * - 记忆项：极轻微半透明背景（3%）+ 主色左侧 3px 竖线
 * - Spring 动画：cubic-bezier(0.22, 1, 0.36, 1)
 *
 * 架构说明：
 * - 常量 MEMORY_TYPE_LABELS / MemoryType 抽离到 ./constants
 * - 单条记忆卡片抽离到 ./MemoryItemCard
 * - 添加记忆表单抽离到 ./AddMemoryForm
 * - 主文件聚焦状态管理与检索逻辑
 */
interface MemoryPanelProps {
  /** 当前对话最新用户消息，用于自动检索相关记忆 */
  currentUserMessage?: string;
  /** 关闭面板回调 */
  onClose?: () => void;
}

const MemoryPanel: React.FC<MemoryPanelProps> = ({ currentUserMessage, onClose }) => {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newMemoryContent, setNewMemoryContent] = useState('');
  const [newMemoryType, setNewMemoryType] = useState<MemoryType>('general');
  const reducedMotion = readPrefersReducedMotion();
  const springTransition = reducedMotion ? 'none' : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease';

  /** 检索记忆：优先用当前用户消息，其次用搜索框输入 */
  const doSearch = useCallback(async (query: string) => {
    if (!query.trim()) {
      setMemories([]);
      return;
    }
    setLoading(true);
    try {
      const res = await searchMemories(query, 8);
      if (res.code === 0 && res.data) {
        setMemories(res.data.items);
      } else {
        setMemories([]);
      }
    } catch {
      setMemories([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // 当当前用户消息变化时，自动检索相关记忆
  useEffect(() => {
    if (currentUserMessage && currentUserMessage.trim().length >= 2) {
      void doSearch(currentUserMessage);
    }
  }, [currentUserMessage, doSearch]);

  const handleSearchSubmit = useCallback(() => {
    void doSearch(searchQuery);
  }, [searchQuery, doSearch]);

  const handleDelete = useCallback(async (id: string) => {
    try {
      const res = await deleteMemory(id);
      if (res.code === 0) {
        setMemories((prev) => prev.filter((m) => m.id !== id));
      }
    } catch {
      // 静默失败，不影响用户
    }
  }, []);

  const handleAddMemory = useCallback(async () => {
    if (!newMemoryContent.trim()) return;
    try {
      const res = await addMemory({ content: newMemoryContent.trim(), memoryType: newMemoryType });
      if (res.code === 0) {
        setNewMemoryContent('');
        setShowAddForm(false);
        // 刷新列表
        void doSearch(searchQuery || currentUserMessage || '');
      }
    } catch {
      // 静默失败
    }
  }, [newMemoryContent, newMemoryType, searchQuery, currentUserMessage, doSearch]);

  return (
    <div
      className="sprite-memory-panel"
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        width: 280,
        background: 'rgba(250,249,247,0.78)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        borderRadius: 12,
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        transition: springTransition,
        zIndex: 10,
      }}
      role="complementary"
      aria-label="助手记忆面板"
    >
      {/* 标题栏 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Brain size={16} strokeWidth={1.75} color="var(--sprite-primary, #4A6FA5)" />
          <span style={{ fontSize: 13, fontWeight: 600, color: '#1A1A1E' }}>助手记忆</span>
          {memories.length > 0 && (
            <span style={{ fontSize: 11, color: 'rgba(26,26,30,0.55)' }}>{memories.length} 条</span>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭记忆面板"
            style={{
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              padding: 4,
              borderRadius: 6,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={14} strokeWidth={1.75} color="rgba(26,26,30,0.55)" />
          </button>
        )}
      </div>

      {/* 搜索栏 */}
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleSearchSubmit(); }}
          placeholder="搜索记忆..."
          style={{
            flex: 1,
            border: '1px solid rgba(74,111,165,0.1)',
            borderRadius: 8,
            padding: '6px 10px',
            fontSize: 12,
            background: 'rgba(255,255,255,0.5)',
            outline: 'none',
          }}
        />
        <button
          type="button"
          onClick={handleSearchSubmit}
          aria-label="搜索"
          style={{
            border: 'none',
            background: 'rgba(74,111,165,0.08)',
            borderRadius: 8,
            padding: '6px 8px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Search size={14} strokeWidth={1.75} color="var(--sprite-primary, #4A6FA5)" />
        </button>
      </div>

      {/* 记忆列表 */}
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {loading && (
          <div style={{ fontSize: 11, color: 'rgba(26,26,30,0.45)', textAlign: 'center', padding: 12 }}>
            检索中...
          </div>
        )}
        {!loading && memories.length === 0 && (
          <div style={{ fontSize: 11, color: 'rgba(26,26,30,0.45)', textAlign: 'center', padding: 16 }}>
            {currentUserMessage ? '当前对话暂无相关记忆' : '输入关键词搜索记忆'}
          </div>
        )}
        {!loading && memories.map((m) => (
          <MemoryItemCard
            key={m.id}
            memory={m}
            onDelete={handleDelete}
            springTransition={springTransition}
          />
        ))}
      </div>

      {/* 添加记忆表单 */}
      {showAddForm && (
        <AddMemoryForm
          content={newMemoryContent}
          memoryType={newMemoryType}
          onContentChange={setNewMemoryContent}
          onTypeChange={setNewMemoryType}
          onSubmit={handleAddMemory}
        />
      )}

      {/* 底部添加按钮 */}
      <button
        type="button"
        onClick={() => setShowAddForm((v) => !v)}
        style={{
          border: 'none',
          background: 'rgba(74,111,165,0.06)',
          borderRadius: 8,
          padding: '8px',
          fontSize: 12,
          color: 'var(--sprite-primary, #4A6FA5)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
        }}
      >
        <Plus size={14} strokeWidth={1.75} />
        {showAddForm ? '取消' : '添加记忆'}
      </button>
    </div>
  );
};

export default MemoryPanel;
