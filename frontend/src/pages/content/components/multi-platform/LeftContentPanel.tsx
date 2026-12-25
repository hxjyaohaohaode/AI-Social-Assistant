/**
 * LeftContentPanel —— 多平台适配页左侧原始内容预览区
 *
 * 设计意图：
 *   - 内容选择器 + 标题/正文/标签/封面预览
 *   - 浅色基底 + 无边框（规范 7.1）
 *
 * 信息时效：截至 2026-07-19
 */
import React from 'react';
import { Select, Spin, Empty } from 'antd';
import Icon from '@/components/Icon';
import type { Content } from '@/types/content';

export interface LeftContentPanelProps {
    contentId: string | undefined;
    contentOptions: Content[];
    contentLoading: boolean;
    selectedContent: Content | null;
    onContentChange: (id: string) => void;
}

const LeftContentPanel: React.FC<LeftContentPanelProps> = ({
    contentId,
    contentOptions,
    contentLoading,
    selectedContent,
    onContentChange,
}) => {
    return (
        <section className="mpa-left">
            <div className="mpa-left__header">
                <Icon name="FileText" size={16} />
                <span>原始内容</span>
            </div>
            <Select
                className="mpa-left__select"
                placeholder="选择要适配的内容"
                showSearch
                value={contentId}
                onChange={onContentChange}
                optionFilterProp="label"
                options={contentOptions.map((c) => ({ value: c.id, label: c.title }))}
            />
            <div className="mpa-left__preview">
                {contentLoading ? (
                    <Spin className="mpa-left__spin" />
                ) : selectedContent ? (
                    <>
                        <div className="mpa-left__content-title">{selectedContent.title}</div>
                        {selectedContent.body && (
                            <div className="mpa-left__content-body">{selectedContent.body}</div>
                        )}
                        {selectedContent.hashtags && selectedContent.hashtags.length > 0 && (
                            <div className="mpa-left__content-tags">
                                {selectedContent.hashtags.map((t) => (
                                    <span key={t} className="mpa-left__content-tag">
                                        {t.startsWith('#') ? t : `#${t}`}
                                    </span>
                                ))}
                            </div>
                        )}
                        {selectedContent.coverText && (
                            <div className="mpa-left__content-cover">
                                <Icon name="Image" size={12} />
                                <span>封面文案：{selectedContent.coverText}</span>
                            </div>
                        )}
                    </>
                ) : (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description="选择内容后此处显示预览"
                    />
                )}
            </div>
        </section>
    );
};

export default LeftContentPanel;
