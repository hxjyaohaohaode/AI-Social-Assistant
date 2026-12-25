import React, { useState, useCallback } from 'react';
import { App, Modal, Form, Input, Select } from 'antd';
import { createAssetCombination, getAssets } from '@/services/assets';
import type { Asset } from '@/services/assets';

/**
 * 素材组合创建 Modal（Task 15 SubTask 15.3）
 *
 * 设计意图：将组合创建表单从主页面抽离，主页面仅管理 Modal 显隐与列表刷新。
 * 内部封装：表单实例、素材分类懒加载、提交校验与错误处理。
 */
interface AssetCombinationFormModalProps {
    open: boolean;
    onCancel: () => void;
    /** 创建成功后回调（主页面用于刷新列表） */
    onCreated: () => void;
}

const AssetCombinationFormModal: React.FC<AssetCombinationFormModalProps> = ({
    open,
    onCancel,
    onCreated,
}) => {
    const { message } = App.useApp();
    const [form] = Form.useForm();
    const [creating, setCreating] = useState(false);
    /** 素材选项缓存（按分类懒加载） */
    const [assetOptions, setAssetOptions] = useState<Record<string, Asset[]>>({});
    const [loadingAssets, setLoadingAssets] = useState<string | null>(null);

    /** 按分类懒加载素材选项（Modal 打开时按需加载，避免首屏加载全部素材） */
    const fetchAssetsByCategory = useCallback(async (category: string) => {
        if (assetOptions[category]) return;
        setLoadingAssets(category);
        try {
            const result = await getAssets({ category, pageSize: 200 });
            setAssetOptions((prev) => ({
                ...prev,
                [category]: result.data?.items ?? [],
            }));
        } catch {
            message.error(`加载${category}素材失败`);
        } finally {
            setLoadingAssets(null);
        }
    }, [assetOptions, message]);

    /** 将单个素材渲染为 Select option label */
    const renderAssetOption = (asset: Asset) => ({
        label: `${asset.fileName} (${asset.category || '未分类'})`,
        value: asset.id,
    });

    const handleCreate = async () => {
        try {
            const values = await form.validateFields();
            setCreating(true);
            await createAssetCombination(values);
            message.success('素材组合已创建');
            form.resetFields();
            onCreated();
        } catch (err) {
            if (err instanceof Error && err.message.includes('validate')) return;
            const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
            const backendMessage = axiosErr.response?.data?.message;
            message.error(`创建失败：${backendMessage || axiosErr.message || '未知错误'}`);
        } finally {
            setCreating(false);
        }
    };

    return (
        <Modal
            title="新建素材组合"
            open={open}
            onOk={handleCreate}
            onCancel={onCancel}
            confirmLoading={creating}
            okText="创建"
            cancelText="取消"
            width={560}
            destroyOnClose
        >
            <Form form={form} layout="vertical">
                <Form.Item
                    name="name"
                    label="组合名称"
                    rules={[{ required: true, message: '请输入组合名称' }]}
                >
                    <Input placeholder="如：小红书美食博主常用组合" />
                </Form.Item>
                <Form.Item name="description" label="描述">
                    <Input.TextArea placeholder="可选，描述这个组合的适用场景" rows={2} />
                </Form.Item>
                <Form.Item
                    name="characterAssetId"
                    label="人物素材"
                    rules={[{ required: true, message: '请选择人物素材' }]}
                >
                    <Select
                        placeholder="选择人物素材"
                        showSearch
                        optionFilterProp="label"
                        loading={loadingAssets === 'character'}
                        onFocus={() => fetchAssetsByCategory('character')}
                        options={(assetOptions['character'] || []).map(renderAssetOption)}
                    />
                </Form.Item>
                <Form.Item
                    name="sceneAssetId"
                    label="场景素材"
                    rules={[{ required: true, message: '请选择场景素材' }]}
                >
                    <Select
                        placeholder="选择场景素材"
                        showSearch
                        optionFilterProp="label"
                        loading={loadingAssets === 'scene'}
                        onFocus={() => fetchAssetsByCategory('scene')}
                        options={(assetOptions['scene'] || []).map(renderAssetOption)}
                    />
                </Form.Item>
                <Form.Item name="propAssetIds" label="道具素材（可多选）">
                    <Select
                        placeholder="选择道具素材"
                        mode="multiple"
                        showSearch
                        optionFilterProp="label"
                        loading={loadingAssets === 'prop'}
                        onFocus={() => fetchAssetsByCategory('prop')}
                        options={(assetOptions['prop'] || []).map(renderAssetOption)}
                    />
                </Form.Item>
                <Form.Item name="backgroundAssetId" label="背景素材">
                    <Select
                        placeholder="选择背景素材"
                        showSearch
                        optionFilterProp="label"
                        loading={loadingAssets === 'background'}
                        onFocus={() => fetchAssetsByCategory('background')}
                        options={(assetOptions['background'] || []).map(renderAssetOption)}
                        allowClear
                    />
                </Form.Item>
                <Form.Item name="musicAssetId" label="音乐素材">
                    <Select
                        placeholder="选择音乐素材"
                        showSearch
                        optionFilterProp="label"
                        loading={loadingAssets === 'music'}
                        onFocus={() => fetchAssetsByCategory('music')}
                        options={(assetOptions['music'] || []).map(renderAssetOption)}
                        allowClear
                    />
                </Form.Item>
                <Form.Item name="tags" label="标签">
                    <Select mode="tags" placeholder="输入标签后回车" tokenSeparators={[',']} />
                </Form.Item>
            </Form>
        </Modal>
    );
};

export default AssetCombinationFormModal;
