import React, { useState } from 'react';
import { Modal, Form, Input, Button, Alert, App, Typography } from 'antd';
import {
    ApiOutlined,
    CheckCircleOutlined,
    CloseCircleOutlined,
    LoadingOutlined,
    LockOutlined,
} from '@ant-design/icons';
import {
    testProviderConnection,
    createProviderByConfig,
    type ProviderCreateInput,
    type Provider,
} from '@/services/model-config';

/**
 * 新增 Provider Modal
 *
 * 设计意图：
 *   对应 spec "自定义 OpenAI 兼容 API" 能力。
 *   表单收集 name + baseUrl + apiKey + modelName 四个字段，
 *   提供独立的"连接测试"按钮，测试通过后才允许提交入库。
 *
 *   安全要求：
 *   - apiKey 字段使用密码输入框，避免肩窥
 *   - 明文 apiKey 仅在内存中暂存，提交后由后端 AES-256-GCM 加密落库
 *   - Modal 关闭时清空表单，避免敏感信息残留
 *
 * 交互流程：
 *   1. 用户填写 4 个字段
 *   2. 点击"连接测试" → 调用 POST /providers/test
 *   3. 测试通过 → 启用"确定"按钮
 *   4. 点击"确定" → 调用 POST /providers 入库 → onSuccess 回调
 *
 * 设计规范：
 *   - 无边框设计（规范 7.1）：表单项无额外边框装饰
 *   - 100ms 内响应（规范 6.3）：测试按钮立即显示 loading 态
 *   - 焦点环可访问性（规范 9.3）：使用 Antd 默认焦点环
 *   - Emoji 禁令（规范 5.1）：使用 SVG 图标
 *
 * 信息时效：截至 2026-07-15
 */

const { Text } = Typography;

type TestState = 'idle' | 'testing' | 'success' | 'failed';

interface ProviderCreateModalProps {
    open: boolean;
    onClose: () => void;
    onSuccess?: (provider: Provider) => void;
}

const ProviderCreateModal: React.FC<ProviderCreateModalProps> = ({
    open,
    onClose,
    onSuccess,
}) => {
    const { message } = App.useApp();
    const [form] = Form.useForm<ProviderCreateInput>();
    const [testState, setTestState] = useState<TestState>('idle');
    const [testMessage, setTestMessage] = useState<string>('');
    const [testLatency, setTestLatency] = useState<number | undefined>(undefined);
    const [submitting, setSubmitting] = useState(false);

    /** 重置表单与测试状态 */
    const resetState = () => {
        form.resetFields();
        setTestState('idle');
        setTestMessage('');
        setTestLatency(undefined);
        setSubmitting(false);
    };

    const handleClose = () => {
        resetState();
        onClose();
    };

    /**
     * 连接测试：调用后端 POST /providers/test
     * 设计意图：表单字段校验通过后才发起测试，避免无效请求
     */
    const handleTest = async () => {
        try {
            const values = await form.validateFields();
            setTestState('testing');
            setTestMessage('');
            setTestLatency(undefined);
            const res = await testProviderConnection(values);
            const result = res.data;
            if (result?.success) {
                setTestState('success');
                setTestMessage(result.message || '连接测试成功');
                setTestLatency(result.latencyMs);
                message.success('连接测试通过，可以提交入库');
            } else {
                setTestState('failed');
                setTestMessage(result?.message || '连接测试失败');
            }
        } catch (error) {
            // validateFields 失败时不改变测试状态（避免误导）
            if (error && typeof error === 'object' && 'errorFields' in error) {
                return;
            }
            setTestState('failed');
            setTestMessage('连接测试请求异常，请检查网络后重试');
        }
    };

    /**
     * 提交入库：调用后端 POST /providers
     * 设计意图：必须测试通过后才允许提交，避免无效配置污染数据库
     */
    const handleSubmit = async () => {
        if (testState !== 'success') {
            message.warning('请先通过连接测试再提交');
            return;
        }
        try {
            const values = await form.validateFields();
            setSubmitting(true);
            const res = await createProviderByConfig(values);
            if (res.data) {
                message.success('Provider 已创建，API Key 已加密存储');
                onSuccess?.(res.data);
                handleClose();
            } else {
                message.error(res.message || '创建失败');
            }
        } catch (error) {
            if (error && typeof error === 'object' && 'errorFields' in error) {
                return;
            }
            message.error('创建失败，请稍后重试');
        } finally {
            setSubmitting(false);
        }
    };

    /** 表单字段变化时重置测试状态（避免用户修改后沿用旧测试结果） */
    const handleValuesChange = () => {
        if (testState !== 'idle') {
            setTestState('idle');
            setTestMessage('');
            setTestLatency(undefined);
        }
    };

    const testButtonIcon = () => {
        switch (testState) {
            case 'testing':
                return React.createElement(LoadingOutlined);
            case 'success':
                return React.createElement(CheckCircleOutlined);
            case 'failed':
                return React.createElement(CloseCircleOutlined);
            default:
                return React.createElement(ApiOutlined);
        }
    };

    return (
        <Modal
            title="新增 Provider（OpenAI 兼容 API）"
            open={open}
            onCancel={handleClose}
            width={520}
            destroyOnClose
            maskClosable={false}
            footer={[
                <Button key="cancel" onClick={handleClose}>
                    取消
                </Button>,
                <Button
                    key="test"
                    icon={testButtonIcon()}
                    onClick={handleTest}
                    loading={testState === 'testing'}
                >
                    连接测试
                </Button>,
                <Button
                    key="submit"
                    type="primary"
                    onClick={handleSubmit}
                    loading={submitting}
                    disabled={testState !== 'success'}
                >
                    确定入库
                </Button>,
            ]}
        >
            <Form
                form={form}
                layout="vertical"
                onValuesChange={handleValuesChange}
                requiredMark="optional"
            >
                <Form.Item
                    name="name"
                    label="Provider 名称"
                    tooltip="用于展示，如：我的 DeepSeek"
                    rules={[
                        { required: true, message: '请输入 Provider 名称' },
                        { max: 50, message: '名称不超过 50 个字符' },
                    ]}
                >
                    <Input placeholder="如：我的 DeepSeek" autoComplete="off" />
                </Form.Item>

                <Form.Item
                    name="baseUrl"
                    label="Base URL"
                    tooltip="OpenAI 兼容 API 地址，如 https://api.deepseek.com/v1"
                    rules={[
                        { required: true, message: '请输入 Base URL' },
                        {
                            pattern: /^https?:\/\/.+/,
                            message: 'URL 必须以 http:// 或 https:// 开头',
                        },
                    ]}
                >
                    <Input placeholder="https://api.deepseek.com/v1" autoComplete="off" />
                </Form.Item>

                <Form.Item
                    name="apiKey"
                    label={
                        <span>
                            <LockOutlined style={{ marginRight: 4 }} />
                            API Key
                        </span>
                    }
                    tooltip="提交后将通过 AES-256-GCM 加密存储，前端仅展示掩码"
                    rules={[
                        { required: true, message: '请输入 API Key' },
                        { min: 8, message: 'API Key 长度异常，请检查' },
                    ]}
                >
                    <Input.Password
                        placeholder="sk-xxx..."
                        autoComplete="new-password"
                        visibilityToggle
                    />
                </Form.Item>

                <Form.Item
                    name="modelName"
                    label="模型名称"
                    tooltip="模型标识，如 deepseek-chat、gpt-4o"
                    rules={[
                        { required: true, message: '请输入模型名称' },
                        { max: 100, message: '模型名称不超过 100 个字符' },
                    ]}
                >
                    <Input placeholder="如 deepseek-chat" autoComplete="off" />
                </Form.Item>
            </Form>

            {testState === 'success' && (
                <Alert
                    type="success"
                    showIcon
                    icon={React.createElement(CheckCircleOutlined)}
                    message={
                        <span>
                            {testMessage}
                            {testLatency !== undefined && (
                                <Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                                    延迟 {testLatency}ms
                                </Text>
                            )}
                        </span>
                    }
                    style={{ marginTop: 8, borderRadius: 8 }}
                />
            )}
            {testState === 'failed' && (
                <Alert
                    type="error"
                    showIcon
                    icon={React.createElement(CloseCircleOutlined)}
                    message={testMessage}
                    style={{ marginTop: 8, borderRadius: 8 }}
                />
            )}
            {testState === 'idle' && (
                <Alert
                    type="info"
                    showIcon
                    message="填写完成后点击「连接测试」，测试通过后才能提交入库"
                    style={{ marginTop: 8, borderRadius: 8 }}
                />
            )}
        </Modal>
    );
};

export default ProviderCreateModal;
