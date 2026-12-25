/**
 * 模板选择器组件（Task 33 SubTask 33.4）
 *
 * 提供统一的模板选择 UI，支持三类模板：
 *   - Prompt 提示词模板（promptTemplates）
 *   - 文案模板（captionTemplates）
 *   - 视频脚本模板（videoScriptTemplates）
 *
 * 设计遵循浅色配色 + 纸张质感 + Spring 动画规范。
 *
 * 数据来源：spec platform-comprehensive-upgrade-v2 Task 33.4
 * 截止时间：2026-07-16
 */
import React, { useMemo, useState } from 'react';
import { Modal, Tabs, Input, Tag, Empty } from 'antd';
import {
  promptTemplates,
  type PromptTemplate,
} from '@/assets/templates/prompt-templates';
import {
  captionTemplates,
  type CaptionTemplate,
} from '@/assets/templates/caption-templates';
import {
  videoScriptTemplates,
  type VideoScriptTemplate,
} from '@/assets/templates/video-script-templates';

export type TemplateCategory = 'prompt' | 'caption' | 'video';

export interface TemplatePickerProps {
  /** 是否可见 */
  open: boolean;
  /** 关闭回调 */
  onClose: () => void;
  /** 选择模板回调 */
  onSelect: (category: TemplateCategory, template: PromptTemplate | CaptionTemplate | VideoScriptTemplate) => void;
  /** 初始分类，默认 prompt */
  defaultCategory?: TemplateCategory;
}

interface TemplateCardProps {
  name: string;
  description: string;
  tags?: string[];
  onClick: () => void;
}

const TemplateCard: React.FC<TemplateCardProps> = ({ name, description, tags, onClick }) => (
  <div
    onClick={onClick}
    style={{
      padding: '16px 20px',
      marginBottom: 8,
      background: '#FAF9F7',
      borderRadius: 12,
      border: '1px solid rgba(232, 231, 227, 0.6)',
      cursor: 'pointer',
      transition: 'all 0.25s cubic-bezier(0.22, 1, 0.36, 1)',
    }}
    onMouseEnter={(e) => {
      e.currentTarget.style.background = '#F5F3EF';
      e.currentTarget.style.boxShadow = '0 4px 12px rgba(26, 26, 30, 0.06)';
    }}
    onMouseLeave={(e) => {
      e.currentTarget.style.background = '#FAF9F7';
      e.currentTarget.style.boxShadow = 'none';
    }}
  >
    <div style={{ fontSize: 14, fontWeight: 500, color: '#1A1A1E', marginBottom: 4 }}>{name}</div>
    <div style={{ fontSize: 12, color: '#6B6A66', lineHeight: 1.5, marginBottom: tags ? 8 : 0 }}>{description}</div>
    {tags && tags.length > 0 && (
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {tags.map((t) => (
          <Tag key={t} style={{ fontSize: 11, margin: 0, background: 'rgba(74, 111, 165, 0.08)', borderColor: 'transparent', color: '#4A6FA5' }}>
            {t}
          </Tag>
        ))}
      </div>
    )}
  </div>
);

const TemplatePicker: React.FC<TemplatePickerProps> = ({
  open,
  onClose,
  onSelect,
  defaultCategory = 'prompt',
}) => {
  const [activeCategory, setActiveCategory] = useState<TemplateCategory>(defaultCategory);
  const [search, setSearch] = useState('');

  const filteredPrompts = useMemo(() => {
    if (!search) return promptTemplates;
    const kw = search.toLowerCase();
    return promptTemplates.filter((t) => t.name.toLowerCase().includes(kw) || t.description.toLowerCase().includes(kw));
  }, [search]);

  const filteredCaptions = useMemo(() => {
    if (!search) return captionTemplates;
    const kw = search.toLowerCase();
    return captionTemplates.filter((t) => t.name.toLowerCase().includes(kw) || t.description.toLowerCase().includes(kw));
  }, [search]);

  const filteredVideos = useMemo(() => {
    if (!search) return videoScriptTemplates;
    const kw = search.toLowerCase();
    return videoScriptTemplates.filter((t) => t.name.toLowerCase().includes(kw) || t.description.toLowerCase().includes(kw));
  }, [search]);

  const handleSelect = (category: TemplateCategory, template: PromptTemplate | CaptionTemplate | VideoScriptTemplate) => {
    onSelect(category, template);
    onClose();
  };

  const tabItems = [
    {
      key: 'prompt' as const,
      label: `提示词模板 (${promptTemplates.length})`,
      children: filteredPrompts.length > 0 ? (
        filteredPrompts.map((t) => (
          <TemplateCard
            key={t.id}
            name={t.name}
            description={t.description}
            tags={t.recommendedModel ? [t.recommendedModel] : undefined}
            onClick={() => handleSelect('prompt', t)}
          />
        ))
      ) : (
        <Empty description="未找到匹配的模板" />
      ),
    },
    {
      key: 'caption' as const,
      label: `文案模板 (${captionTemplates.length})`,
      children: filteredCaptions.length > 0 ? (
        filteredCaptions.map((t) => (
          <TemplateCard
            key={t.id}
            name={t.name}
            description={t.description}
            tags={[t.type, t.platform]}
            onClick={() => handleSelect('caption', t)}
          />
        ))
      ) : (
        <Empty description="未找到匹配的模板" />
      ),
    },
    {
      key: 'video' as const,
      label: `视频脚本 (${videoScriptTemplates.length})`,
      children: filteredVideos.length > 0 ? (
        filteredVideos.map((t) => (
          <TemplateCard
            key={t.id}
            name={t.name}
            description={t.description}
            tags={[`${t.totalDuration}s`, t.type]}
            onClick={() => handleSelect('video', t)}
          />
        ))
      ) : (
        <Empty description="未找到匹配的模板" />
      ),
    },
  ];

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={640}
      title="选择模板"
      styles={{ body: { maxHeight: '60vh', overflow: 'auto' } }}
    >
      <Input.Search
        placeholder="搜索模板名称或描述"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        style={{ marginBottom: 16 }}
        allowClear
      />
      <Tabs
        activeKey={activeCategory}
        onChange={(k) => setActiveCategory(k as TemplateCategory)}
        items={tabItems}
      />
    </Modal>
  );
};

export default TemplatePicker;
