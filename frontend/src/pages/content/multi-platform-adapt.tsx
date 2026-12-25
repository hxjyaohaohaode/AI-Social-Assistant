/**
 * 多平台 AI 适配主页面（任务3.1）
 *
 * 三栏布局（非对称构图 — 规范 3.2）：
 *   - 左侧：原始内容预览（内容选择器 + 标题/正文/封面）
 *   - 中部：风格选择器（StyleSelector）
 *   - 右侧：AI 生成的多平台版本（AdaptationResultCard 列表）
 *
 * 数据流：
 *   1. 左侧选择内容 → getContent(contentId) 拉取详情
 *   2. 中部调整创意度/风格/平台 → state 同步到 StyleSelector
 *   3. 点击"开始 AI 适配" → adaptContent({contentId, style, creativity, platforms})
 *   4. 响应返回后右侧依次渲染 AdaptationResultCard（错峰入场 80ms — 规范 6.4）
 *
 * 设计规范：
 *   - 浅色基底 #FAF9F7（规范 2.1）
 *   - 无边框，靠阴影区分（规范 7.1）
 *   - Spring 动效（规范 6.2）
 *   - 非对称构图：左 24% / 中 30% / 右 46%（规范 3.2）
 *
 * 信息时效：截至 2026-07-19
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { App } from 'antd';
import Icon from '@/components/Icon';
import { ScrollReveal } from '@/components/react-bits';
import { getContentList, getContent, adaptContent, createContent } from '@/services/content';
import type { Content, ContentCreateParams } from '@/types/content';
import type { AdaptPlatform, PlatformAdaptation } from '@/services/content';
import StyleSelector, { DEFAULT_STYLE_SELECTOR_VALUE } from './components/multi-platform/StyleSelector';
import type { StyleSelectorValue } from './components/multi-platform/StyleSelector';
import LeftContentPanel from './components/multi-platform/LeftContentPanel';
import RightResultsPanel from './components/multi-platform/RightResultsPanel';
import { PLATFORM_LABEL_MAP } from './components/multi-platform/constants';
import './multi-platform-adapt.less';

const MultiPlatformAdaptPage: React.FC = () => {
    const { message } = App.useApp();
    const navigate = useNavigate();

    // 内容选择状态
    const [contentOptions, setContentOptions] = useState<Content[]>([]);
    const [contentId, setContentId] = useState<string | undefined>();
    const [selectedContent, setSelectedContent] = useState<Content | null>(null);
    const [contentLoading, setContentLoading] = useState(false);

    // 风格选择器状态
    const [styleValue, setStyleValue] = useState<StyleSelectorValue>(DEFAULT_STYLE_SELECTOR_VALUE);

    // 适配结果状态
    const [adaptations, setAdaptations] = useState<PlatformAdaptation[]>([]);
    const [adapting, setAdapting] = useState(false);

    /** 拉取内容选项列表（仅取最近 50 条用于下拉选择） */
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const res = await getContentList({ page: 1, pageSize: 50 });
                if (cancelled) return;
                setContentOptions(res.data.items);
            } catch (err) {
                if (cancelled) return;
                const msg = err instanceof Error ? err.message : '内容列表加载失败';
                message.error(msg);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [message]);

    /** 选中内容后拉取详情 */
    const handleContentChange = useCallback(
        async (id: string) => {
            setContentId(id);
            setContentLoading(true);
            try {
                const res = await getContent(id);
                setSelectedContent(res.data);
            } catch (err) {
                const msg = err instanceof Error ? err.message : '内容详情加载失败';
                message.error(msg);
                setSelectedContent(null);
            } finally {
                setContentLoading(false);
            }
        },
        [message],
    );

    /** 调用 AI 适配接口 */
    const handleAdapt = useCallback(async () => {
        if (!contentId) {
            message.warning('请先选择要适配的内容');
            return;
        }
        setAdapting(true);
        // 清空旧结果，让新结果入场动画重新触发
        setAdaptations([]);
        try {
            const res = await adaptContent({
                contentId,
                style: styleValue.style,
                creativity: styleValue.creativity,
                platforms: styleValue.platforms,
            });
            setAdaptations(res.data.adaptations || []);
            if (!res.data.adaptations?.length) {
                message.info('AI 未返回适配结果，请稍后重试');
            } else {
                message.success(`已生成 ${res.data.adaptations.length} 个平台版本`);
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'AI 适配失败，请稍后重试';
            message.error(msg);
        } finally {
            setAdapting(false);
        }
    }, [contentId, styleValue, message]);

    /** 重新生成单平台版本：复用当前配置，仅传该平台 */
    const handleRegenerate = useCallback(
        async (platform: AdaptPlatform) => {
            if (!contentId) return;
            try {
                const res = await adaptContent({
                    contentId,
                    style: styleValue.style,
                    creativity: styleValue.creativity,
                    platforms: [platform],
                });
                const fresh = res.data.adaptations?.[0];
                if (!fresh) {
                    message.warning(`${PLATFORM_LABEL_MAP[platform]} 版本生成失败`);
                    return;
                }
                setAdaptations((prev) =>
                    prev.map((item) => (item.platform === platform ? fresh : item)),
                );
                message.success(`${PLATFORM_LABEL_MAP[platform]} 版本已重新生成`);
            } catch (err) {
                const msg = err instanceof Error ? err.message : `${PLATFORM_LABEL_MAP[platform]} 版本重新生成失败`;
                message.error(msg);
            }
        },
        [contentId, styleValue, message],
    );

    /**
     * 保存到内容中心：调用 createContent API 创建草稿内容
     * 真实落库，跳转到内容详情页编辑/查看
     */
    const handleSave = useCallback(
        async (adaptation: PlatformAdaptation) => {
            try {
                const params: ContentCreateParams = {
                    title: adaptation.title,
                    body: adaptation.body,
                    contentType: 'article',
                    platform: adaptation.platform,
                    hashtags: adaptation.tags,
                    coverText: adaptation.cover,
                    metadata: {
                        source: 'multi-platform-adapt',
                        originalContentId: contentId,
                    },
                };
                const result = await createContent(params);
                const newId = result.data?.id;
                message.success(`已保存 ${PLATFORM_LABEL_MAP[adaptation.platform]} 版本到内容中心`);
                if (newId) {
                    navigate(`/content/${newId}/detail`);
                }
            } catch (err) {
                const msg = err instanceof Error ? err.message : '保存失败，请稍后重试';
                message.error(msg);
            }
        },
        [contentId, message, navigate],
    );

    /**
     * 直接发布：保存为草稿后跳转到矩阵发布页，预选该内容
     * 链路：适配结果 → createContent → /matrix/publish?contentId=xxx
     */
    const handlePublish = useCallback(
        async (adaptation: PlatformAdaptation) => {
            try {
                const params: ContentCreateParams = {
                    title: adaptation.title,
                    body: adaptation.body,
                    contentType: 'article',
                    platform: adaptation.platform,
                    hashtags: adaptation.tags,
                    coverText: adaptation.cover,
                    metadata: {
                        source: 'multi-platform-adapt',
                        originalContentId: contentId,
                    },
                };
                const result = await createContent(params);
                const newId = result.data?.id;
                if (!newId) {
                    message.error('保存内容失败，未获取到内容 ID');
                    return;
                }
                message.success(`已创建 ${PLATFORM_LABEL_MAP[adaptation.platform]} 版本草稿，即将跳转到发布页`);
                navigate(`/matrix/publish?contentId=${encodeURIComponent(newId)}`);
            } catch (err) {
                const msg = err instanceof Error ? err.message : '发布准备失败，请稍后重试';
                message.error(msg);
            }
        },
        [contentId, message, navigate],
    );

    return (
        <div className="page-container mpa-page">
            <div className="mpa-page__header">
                <ScrollReveal delay={0}>
                    <h2 className="mpa-page__title">
                        <Icon name="Sparkles" size={22} />
                        多平台 AI 适配
                    </h2>
                    <p className="mpa-page__subtitle">
                        一份内容，AI 自动生成多平台版本 — 创意度可调，风格可选
                    </p>
                </ScrollReveal>
            </div>

            <div className="mpa-page__grid">
                {/* 左侧：原始内容预览 */}
                <LeftContentPanel
                    contentId={contentId}
                    contentOptions={contentOptions}
                    contentLoading={contentLoading}
                    selectedContent={selectedContent}
                    onContentChange={handleContentChange}
                />

                {/* 中部：风格选择器 */}
                <section className="mpa-middle">
                    <StyleSelector
                        value={styleValue}
                        onChange={setStyleValue}
                        loading={adapting}
                        onAdapt={handleAdapt}
                        contentReady={!!contentId}
                    />
                </section>

                {/* 右侧：AI 生成的多平台版本 */}
                <RightResultsPanel
                    adapting={adapting}
                    adaptations={adaptations}
                    hasContent={!!contentId}
                    onRegenerate={handleRegenerate}
                    onSave={handleSave}
                    onPublish={handlePublish}
                />
            </div>
        </div>
    );
};

export default MultiPlatformAdaptPage;
