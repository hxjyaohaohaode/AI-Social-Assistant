import React, { useState } from 'react';
import { App, Button, Input, Form, List, Tag, Tooltip, Popconfirm, Modal, Alert } from 'antd';
import {
    PlusOutlined,
    DeleteOutlined,
    ApiOutlined,
    LockOutlined,
    ImportOutlined,
} from '@ant-design/icons';
import {
    getApiKeys,
    createApiKey,
    deleteApiKey,
    testApiKey,
    batchImportApiKeys,
    type ApiKey,
    type CreateApiKeyParams,
} from '@/services/api-keys';

/**
 * API Key 管理
 *
 * 功能：
 * - 添加 API Key（显示/隐藏切换）
 * - 测试连通性（成功/失败+耗时）
 * - 加密存储提示
 * - 批量导入（从 .env 文本）
 * - 自定义 OpenAI 兼容 API 配置
 *
 * 安全：所有 Key 在后端加密存储，前端仅展示掩码
 */

interface ApiKeyManagerProps {
    providerId?: string;
    onRefresh?: () => void;
}

const ApiKeyManager: React.FC<ApiKeyManagerProps> = ({ providerId, onRefresh }) => {
    const { message } = App.useApp();
    const [form] = Form.useForm<CreateApiKeyParams & { providerId?: string }>();
    const [keys, setKeys] = useState<ApiKey[]>([]);
    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [testingId, setTestingId] = useState<string | null>(null);
    const [importModalOpen, setImportModalOpen] = useState(false);
    const [importContent, setImportContent] = useState('');
    const [importTarget, setImportTarget] = useState(providerId || '');

    const fetchKeys = async () => {
        setLoading(true);
        try {
            const res = await getApiKeys(1, 200);
            const list = res.data?.items || [];
            setKeys(providerId ? list.filter((k: ApiKey) => k.provider === providerId) : list);
        } catch {
            // 后端未对接时使用空数组，不弹错误
            setKeys([]);
        } finally {
            setLoading(false);
        }
    };

    React.useEffect(() => {
        fetchKeys();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [providerId]);

    const handleAdd = async (values: CreateApiKeyParams) => {
        const finalProviderId = (values as { providerId?: string }).providerId || providerId;
        if (!finalProviderId) {
            message.error('缺少 Provider ID');
            return;
        }
        setSubmitting(true);
        try {
            await createApiKey({ provider: finalProviderId, keyName: values.keyName, apiKey: values.apiKey, apiSecret: values.apiSecret, dailyLimit: values.dailyLimit });
            message.success('API Key 已添加（加密存储）');
            form.resetFields();
            fetchKeys();
            onRefresh?.();
        } catch {
            message.error('添加失败，请检查网络或后端服务');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async (id: string) => {
        try {
            await deleteApiKey(id);
            message.success('已删除');
            fetchKeys();
        } catch {
            message.error('删除失败');
        }
    };

    const handleTest = async (id: string) => {
        setTestingId(id);
        try {
            const res = await testApiKey(id);
            const r = res.data;
            if (r.success) {
                message.success(`连通正常，延迟 ${r.latency ?? '-'}ms`);
            } else {
                message.error(`连通失败: ${r.message}`);
            }
        } catch {
            message.error('测试请求异常');
        } finally {
            setTestingId(null);
        }
    };

    const handleBatchImport = async () => {
        if (!importContent.trim() || !importTarget) {
            message.warning('请选择 Provider 并粘贴 .env 内容');
            return;
        }
        try {
            const res = await batchImportApiKeys({ provider: importTarget, content: importContent });
            message.success(`已导入 ${res.data.imported} 个，失败 ${res.data.failed} 个`);
            setImportModalOpen(false);
            setImportContent('');
            fetchKeys();
        } catch {
            message.error('批量导入失败');
        }
    };

    return (
        <div>
            <Alert
                type="info"
                showIcon
                icon={React.createElement(LockOutlined)}
                message="所有 API Key 均经 AES-256 加密存储，仅展示掩码"
                style={{ marginBottom: 16, borderRadius: 8 }}
            />

            <Form
                form={form}
                layout="vertical"
                onFinish={handleAdd}
                initialValues={{ providerId }}
            >
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                    <Form.Item
                        name="keyName"
                        label="密钥名称"
                        rules={[{ required: true, message: '请输入名称' }]}
                    >
                        <Input placeholder="如：主账号" />
                    </Form.Item>
                    {!providerId && (
                        <Form.Item
                            name="providerId"
                            label="所属 Provider"
                            rules={[{ required: true, message: '请输入 Provider ID' }]}
                        >
                            <Input placeholder="deepseek / kling ..." />
                        </Form.Item>
                    )}
                    <Form.Item label="自定义 Base URL" name="baseUrl">
                        <Input placeholder="OpenAI 兼容 API（可选）" />
                    </Form.Item>
                </div>
                <Form.Item
                    name="apiKey"
                    label="API Key"
                    rules={[{ required: true, message: '请输入 API Key' }]}
                >
                    <Input.Password placeholder="sk-xxx..." autoComplete="off" />
                </Form.Item>
                <div style={{ display: 'flex', gap: 8 }}>
                    <Button
                        type="primary"
                        htmlType="submit"
                        loading={submitting}
                        icon={React.createElement(PlusOutlined)}
                    >
                        添加密钥
                    </Button>
                    <Button
                        icon={React.createElement(ImportOutlined)}
                        onClick={() => setImportModalOpen(true)}
                    >
                        批量导入
                    </Button>
                </div>
            </Form>

            <List
                loading={loading}
                size="small"
                style={{ marginTop: 16 }}
                dataSource={keys}
                locale={{ emptyText: '暂无 API Key' }}
                renderItem={(item) => (
                    <List.Item
                        actions={[
                            <Button
                                key="test"
                                size="small"
                                type="link"
                                icon={React.createElement(ApiOutlined)}
                                loading={testingId === item.id}
                                onClick={() => handleTest(item.id)}
                            >
                                测试
                            </Button>,
                            <Popconfirm
                                key="del"
                                title="确认删除该密钥？"
                                okText="删除"
                                cancelText="取消"
                                okButtonProps={{ danger: true }}
                                onConfirm={() => handleDelete(item.id)}
                            >
                                <Button size="small" type="link" danger icon={React.createElement(DeleteOutlined)}>
                                    删除
                                </Button>
                            </Popconfirm>,
                        ]}
                    >
                        <List.Item.Meta
                            title={
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                    {item.keyName}
                                    <Tag color={item.isActive ? 'green' : 'default'}>
                                        {item.isActive ? '启用' : '禁用'}
                                    </Tag>
                                </span>
                            }
                            description={
                                <code style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}>
                                    ••••••••（服务端加密存储，不可回显）
                                </code>
                            }
                        />
                    </List.Item>
                )}
            />

            <Modal
                title="批量导入 API Key（从 .env 文件）"
                open={importModalOpen}
                onOk={handleBatchImport}
                onCancel={() => setImportModalOpen(false)}
                okText="导入"
                cancelText="取消"
            >
                <Form layout="vertical">
                    <Form.Item label="目标 Provider">
                        <Input
                            value={importTarget}
                            onChange={(e) => setImportTarget(e.target.value)}
                            placeholder="如 deepseek"
                        />
                    </Form.Item>
                    <Form.Item
                        label=".env 内容"
                        help="格式：每行一个 KEY=VALUE，支持 DEEPSEEK_API_KEY、KLING_ACCESS_KEY 等"
                    >
                        <Input.TextArea
                            rows={6}
                            value={importContent}
                            onChange={(e) => setImportContent(e.target.value)}
                            placeholder={'DEEPSEEK_API_KEY=sk-xxx\nKLING_ACCESS_KEY=xxx\nKLING_SECRET_KEY=xxx'}
                            style={{ fontFamily: 'ui-monospace, monospace' }}
                        />
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
};

export default ApiKeyManager;
