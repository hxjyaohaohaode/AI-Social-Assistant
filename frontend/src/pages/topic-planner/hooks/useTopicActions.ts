/**
 * 选题规划页 - 事件处理钩子。
 *
 * 设计意图：
 *   将主页面的事件回调（创建/删除/状态切换/AI推荐等）与 Modal 状态从组件中抽离，
 *   使主组件专注于布局编排与外部状态管理，遵循单一职责原则。
 *
 * 依赖：
 *   - useTopics 钩子返回的数据加载函数
 *   - antd App 上下文（message/modal）
 *   - react-router navigate
 *   - antd Form 实例（用于创建选题表单）
 */

import { useState } from 'react';
import { App, Form } from 'antd';
import { useNavigate } from 'react-router-dom';
import {
    createTopic,
    deleteTopic,
    recommendTopics,
    updateTopicStatus,
} from '@/services/topic-planner';
import type { Topic, TopicStatus } from '@/types/closed-loop';
import type { CollectedContent } from '@/services/collection';
import { STATUS_LABEL_MAP } from '../constants';
import type { CreateTopicFormValues } from '../types';
import type { RecommendFormValue } from '../components/AIRecommendCard';

/** useTopicActions 钩子参数 */
interface UseTopicActionsParams {
    form: ReturnType<typeof Form.useForm<CreateTopicFormValues>>[0];
    loadTopics: () => Promise<void>;
}

/** useTopicActions 钩子返回值 */
export interface UseTopicActionsResult {
    /** AI 推荐中 */
    recommending: boolean;
    /** 创建 Modal 是否打开 */
    createModalOpen: boolean;
    /** 创建中（confirmLoading） */
    creating: boolean;
    /** 引用的采集记录 */
    referencedCollection: CollectedContent | null;
    /** AI 智能推荐 */
    handleRecommend: (form: RecommendFormValue) => Promise<void>;
    /** 切换选题状态 */
    handleStatusChange: (id: string, status: TopicStatus) => Promise<void>;
    /** 删除选题（二次确认） */
    handleDelete: (id: string, title: string) => void;
    /** 打开创建 Modal，可选预填采集记录 */
    openCreateModalWithCollection: (content: CollectedContent | null) => void;
    /** 提交创建选题 */
    handleCreateTopic: () => Promise<void>;
    /** 取消创建 */
    handleCreateModalCancel: () => void;
    /** 采用选题（跳转到内容创建页） */
    handleAdoptTopic: (topic: Topic) => void;
}

/**
 * 选题事件处理钩子
 *
 * 使用方式：
 *   const actions = useTopicActions({ form, loadTopics });
 *   // actions.handleRecommend(...)
 */
export const useTopicActions = ({ form, loadTopics }: UseTopicActionsParams): UseTopicActionsResult => {
    const { message, modal } = App.useApp();
    const navigate = useNavigate();

    const [recommending, setRecommending] = useState(false);
    const [createModalOpen, setCreateModalOpen] = useState(false);
    const [creating, setCreating] = useState(false);
    const [referencedCollection, setReferencedCollection] = useState<CollectedContent | null>(null);

    const handleRecommend = async (recommendForm: RecommendFormValue) => {
        setRecommending(true);
        try {
            const result = await recommendTopics({
                platform: recommendForm.platform,
                industry: recommendForm.industry || undefined,
                targetAudience: recommendForm.targetAudience || undefined,
                count: recommendForm.count,
            });
            const newTopics = result.data || [];
            message.success(`AI 推荐了 ${newTopics.length} 个选题`);
            await loadTopics();
        } catch {
            message.error('AI 推荐失败，请稍后重试');
        } finally {
            setRecommending(false);
        }
    };

    const handleStatusChange = async (id: string, status: TopicStatus) => {
        try {
            await updateTopicStatus(id, { status });
            message.success(`选题状态已更新为：${STATUS_LABEL_MAP[status]}`);
            await loadTopics();
        } catch {
            message.error('状态更新失败');
        }
    };

    const handleDelete = (id: string, title: string) => {
        modal.confirm({
            title: '确认删除',
            content: `确定要删除选题「${title}」吗？此操作不可撤销。`,
            okText: '删除', okType: 'danger', cancelText: '取消',
            onOk: async () => {
                try {
                    await deleteTopic(id);
                    message.success('选题已删除');
                    await loadTopics();
                } catch {
                    message.error('删除失败');
                }
            },
        });
    };

    const openCreateModalWithCollection = (content: CollectedContent | null) => {
        setReferencedCollection(content);
        if (content) {
            const mergedKeywords = Array.from(
                new Set([...(content.tags || []), ...(content.topics || [])]),
            ).slice(0, 8);
            const descriptionText = content.description || content.title || '';
            const differentiationText = mergedKeywords.length > 0
                ? `参考采集热点的角度：${mergedKeywords.slice(0, 3).join(' / ')}`
                : '';
            form.setFieldsValue({
                title: content.title || '',
                description: descriptionText,
                platform: content.platform,
                keywords: mergedKeywords,
                differentiation: differentiationText,
                targetAudience: '',
            });
        } else {
            form.resetFields();
            form.setFieldsValue({ platform: 'douyin' });
        }
        setCreateModalOpen(true);
    };

    const handleCreateTopic = async () => {
        try {
            const values = await form.validateFields();
            setCreating(true);
            // 流程衔接（任务1）：创建选题成功后自动跳转内容创建页并预填
            const result = await createTopic({
                title: values.title,
                description: values.description,
                platform: values.platform,
                keywords: values.keywords,
                differentiation: values.differentiation,
                targetAudience: values.targetAudience,
            });
            message.success('选题已创建，即将跳转创作内容');
            setCreateModalOpen(false);
            form.resetFields();
            setReferencedCollection(null);
            await loadTopics();
            const createdTopicId = result.data?.id ?? '';
            const params = new URLSearchParams({
                topicId: createdTopicId,
                topicTitle: values.title,
                desc: values.description || '',
                platform: values.platform,
            });
            navigate(`/content/create?${params.toString()}`);
        } catch (err) {
            const isValidationError = err && typeof err === 'object' && 'errorFields' in err;
            if (!isValidationError) {
                message.error('创建选题失败');
            }
        } finally {
            setCreating(false);
        }
    };

    const handleCreateModalCancel = () => {
        setCreateModalOpen(false);
        setReferencedCollection(null);
        form.resetFields();
    };

    const handleAdoptTopic = (topic: Topic) => {
        const params = new URLSearchParams({
            fromTopic: topic.id,
            title: topic.title,
            desc: topic.description,
            platform: topic.platform,
        });
        navigate(`/content/create?${params.toString()}`);
    };

    return {
        recommending,
        createModalOpen,
        creating,
        referencedCollection,
        handleRecommend,
        handleStatusChange,
        handleDelete,
        openCreateModalWithCollection,
        handleCreateTopic,
        handleCreateModalCancel,
        handleAdoptTopic,
    };
};
