import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { App, Card, Form, Input, Button, Select, Space, Divider, Tag, Table, Modal, InputNumber, Tooltip, Popconfirm, Steps, Alert } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { PlusOutlined, DeleteOutlined, ApiOutlined, CheckCircleOutlined, CloseCircleOutlined, ReloadOutlined, RobotOutlined, VideoCameraOutlined, PictureOutlined, EyeOutlined, ThunderboltOutlined, GlobalOutlined, LinkOutlined, FileTextOutlined, DollarOutlined, SafetyCertificateOutlined, QuestionCircleOutlined, KeyOutlined } from '@ant-design/icons';
import { getApiKeys, createApiKey, updateApiKey, deleteApiKey, testApiKey, getProviders } from '@/services/api-keys';
import type { ApiKey, CreateApiKeyParams, TestApiKeyResult, ProviderInfo } from '@/services/api-keys';
import TypeWriter from '@/components/TypeWriter';

const PROVIDER_COLORS: Record<string, string> = { deepseek: '#1677ff', kling: '#722ed1', jimeng: '#eb2f96', tongyi: '#fa8c16', mimo: '#13c2c2', coze: '#52c41a' };

const PROVIDER_ICON: Record<string, React.ReactNode> = {
  deepseek: React.createElement(RobotOutlined), kling: React.createElement(VideoCameraOutlined),
  jimeng: React.createElement(PictureOutlined), tongyi: React.createElement(EyeOutlined),
  mimo: React.createElement(ThunderboltOutlined), coze: React.createElement(GlobalOutlined),
};

const FALLBACK: ProviderInfo[] = [
  { key: 'deepseek', name: 'DeepSeek', description: 'AI对话 / 文案生成 / Agent推理', docsUrl: 'https://platform.deepseek.com/api_keys', registerUrl: 'https://platform.deepseek.com/', pricingUrl: 'https://platform.deepseek.com/pricing', statusUrl: 'https://status.deepseek.com/', guideSteps: ['注册DeepSeek账号', '进入API Keys页面', '创建新密钥', '复制Key'], keyFields: ['API Key'], models: ['deepseek-chat', 'deepseek-reasoner'], icon: 'robot' },
  { key: 'kling', name: '可灵AI Kling', description: '视频生成', docsUrl: 'https://platform.klingai.com/docs', registerUrl: 'https://platform.klingai.com/', pricingUrl: 'https://platform.klingai.com/pricing', statusUrl: 'https://platform.klingai.com/', guideSteps: ['注册可灵AI平台', '进入个人中心', '获取Key'], keyFields: ['Access Key', 'Secret Key'], models: ['kling-v1', 'kling-v2'], icon: 'video-camera' },
  { key: 'jimeng', name: '即梦AI Jimeng', description: '图片生成，火山引擎', docsUrl: 'https://www.volcengine.com/docs/6791', registerUrl: 'https://console.volcengine.com/', pricingUrl: 'https://www.volcengine.com/docs/6791/1329509', statusUrl: 'https://console.volcengine.com/', guideSteps: ['登录火山引擎控制台', '开通即梦AI', '获取Key'], keyFields: ['Access Key', 'Secret Key'], models: ['jimeng-t2i-v2', 'jimeng-i2i-v2'], icon: 'picture' },
  { key: 'tongyi', name: '通义万相', description: '图片生成（备用）', docsUrl: 'https://help.aliyun.com/document_detail/2712535.html', registerUrl: 'https://dashscope.console.aliyun.com/', pricingUrl: 'https://help.aliyun.com/document_detail/2712570.html', statusUrl: 'https://status.aliyun.com/', guideSteps: ['登录阿里云DashScope', '创建API Key', '复制Key'], keyFields: ['API Key'], models: ['wanx-v1'], icon: 'eye' },
  { key: 'mimo', name: 'MiMo 小米', description: '提示词优化 / 多模态', docsUrl: 'https://mimo.xiaomi.com/', registerUrl: 'https://mimo.xiaomi.com/', pricingUrl: 'https://mimo.xiaomi.com/pricing', statusUrl: 'https://mimo.xiaomi.com/', guideSteps: ['注册MiMo平台', '创建API密钥'], keyFields: ['API Key'], models: ['mimo-v1'], icon: 'thunderbolt' },
  { key: 'coze', name: 'Coze', description: '数据采集与分析', docsUrl: 'https://www.coze.com/docs', registerUrl: 'https://www.coze.com/', pricingUrl: 'https://www.coze.com/pricing', statusUrl: 'https://www.coze.com/', guideSteps: ['注册Coze平台', '创建访问令牌'], keyFields: ['Access Token'], models: ['coze-workflow'], icon: 'global' },
];

const providerList = [{ value: 'deepseek', label: 'DeepSeek' }, { value: 'kling', label: '可灵AI Kling' }, { value: 'jimeng', label: '即梦AI Jimeng' }, { value: 'tongyi', label: '通义万相' }, { value: 'mimo', label: 'MiMo 小米' }, { value: 'coze', label: 'Coze' }];
const providerMap = Object.fromEntries(providerList.map(p => [p.value, p.label]));

const ApiKeysPage: React.FC = () => {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [editForm] = Form.useForm();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestApiKeyResult>>({});
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<ApiKey | null>(null);
  const [providerFilter, setProviderFilter] = useState<string | undefined>(undefined);
  const [providerDetail, setProviderDetail] = useState<ProviderInfo | null>(null);
  const [providerData, setProviderData] = useState<ProviderInfo[]>(FALLBACK);

  const fetchKeys = useCallback(async () => {
    setLoading(true);
    try { const r = await getApiKeys(); setKeys(r.data.items || []); }
    catch { message.error('加载失败'); }
    finally { setLoading(false); }
  }, []);

  const fetchProviders = useCallback(async () => {
    try { const r = await getProviders(); if (r.data?.length) setProviderData(r.data); }
    catch { /* getProviders 失败时使用 FALLBACK 数据，无需提示用户 */ }
  }, []);

  useEffect(() => { fetchKeys(); fetchProviders(); }, [fetchKeys, fetchProviders]);

  const providerInfoMap = useMemo(() => {
    const m: Record<string, ProviderInfo> = {};
    providerData.forEach(p => { m[p.key] = p; });
    return m;
  }, [providerData]);

  const activeSet = useMemo(() => new Set(keys.filter(k => k.isActive).map(k => k.provider)), [keys]);
  const filtered = useMemo(() => !providerFilter ? keys : keys.filter(k => k.provider === providerFilter), [keys, providerFilter]);

  const handleAdd = async (vals: CreateApiKeyParams) => {
    setSubmitting(true);
    try { await createApiKey(vals); message.success('添加成功'); form.resetFields(); fetchKeys(); }
    catch { message.error('添加失败'); }
    finally { setSubmitting(false); }
  };

  const handleEdit = useCallback((r: ApiKey) => { setEditingKey(r); editForm.setFieldsValue({ keyName: r.keyName, dailyLimit: r.dailyLimit, isActive: r.isActive }); setEditModalOpen(true); }, [editForm]);

  const handleEditSave = async () => {
    if (!editingKey) return;
    try { const v = await editForm.validateFields(); await updateApiKey(editingKey.id, v); message.success('更新成功'); setEditModalOpen(false); fetchKeys(); }
    catch { message.error('更新失败'); }
  };

  const handleDelete = useCallback(async (id: string) => { try { await deleteApiKey(id); message.success('已删除'); fetchKeys(); } catch { message.error('删除失败'); } }, [message, fetchKeys]);

  const handleTest = useCallback(async (id: string) => {
    setTestingId(id);
    try { const r = await testApiKey(id); setTestResults(prev => ({ ...prev, [id]: r.data })); message[r.data.success ? 'success' : 'error'](r.data.success ? `延迟 ${r.data.latency}ms` : r.data.message); }
    catch { message.error('测试失败'); }
    finally { setTestingId(null); }
  }, [message]);

  const columns: ColumnsType<ApiKey> = useMemo(() => ([
    { title: '提供商', dataIndex: 'provider', key: 'provider', width: 140, render: (p: string) => { const c = PROVIDER_COLORS[p] || '#1677ff'; const i = PROVIDER_ICON[p] || React.createElement(ApiOutlined); return React.createElement(Tag, { color: c, icon: i, style: { cursor: 'pointer', marginRight: 0 }, onClick: () => { const info = providerInfoMap[p]; if (info) setProviderDetail(info); } }, providerMap[p] || p); } },
    { title: '密钥名称', dataIndex: 'keyName', key: 'keyName', ellipsis: true },
    { title: '状态', dataIndex: 'isActive', key: 'isActive', width: 80, render: (a: boolean) => a ? React.createElement(Tag, { color: 'green', icon: React.createElement(CheckCircleOutlined) }, '启用') : React.createElement(Tag, { color: 'default', icon: React.createElement(CloseCircleOutlined) }, '禁用') },
    { title: '今日用量', key: 'usage', width: 120, render: (_: unknown, r: ApiKey) => { if (!r.dailyLimit) return React.createElement('span', { style: { color: 'var(--text-secondary)' } }, `${r.usedToday ?? 0} 次`); const pct = r.dailyLimit > 0 ? Math.round(((r.usedToday ?? 0) / r.dailyLimit) * 100) : 0; return React.createElement(Tooltip, { title: `今日 ${r.usedToday ?? 0} / ${r.dailyLimit} 次` }, React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } }, React.createElement('div', { style: { flex: 1, height: 4, background: 'var(--border-color)', borderRadius: 2, overflow: 'hidden' } }, React.createElement('div', { style: { width: `${Math.min(pct, 100)}%`, height: '100%', background: pct > 80 ? 'var(--error-color)' : 'var(--primary-color)', borderRadius: 2, transition: 'transform 0.3s var(--spring-medium)' } })), React.createElement('span', { style: { fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap' } }, `${pct}%`))); } },
    { title: '测试', key: 'test', width: 100, render: (_: unknown, r: ApiKey) => { const result = testResults[r.id]; return React.createElement(Space, { size: 4 }, React.createElement(Button, { type: 'link', size: 'small', icon: React.createElement(ApiOutlined), loading: testingId === r.id, onClick: () => handleTest(r.id) }, '测试'), result && React.createElement(Tooltip, { title: result.message }, result.success ? React.createElement(CheckCircleOutlined, { style: { color: 'var(--success-color)' } }) : React.createElement(CloseCircleOutlined, { style: { color: 'var(--error-color)' } }))); } },
    { title: '创建时间', dataIndex: 'createdAt', key: 'createdAt', width: 160 },
    { title: '操作', key: 'action', width: 150, render: (_: unknown, r: ApiKey) => React.createElement(Space, { size: 0 }, React.createElement(Button, { type: 'link', size: 'small', onClick: () => handleEdit(r) }, '编辑'), React.createElement(Popconfirm, { title: '确定删除？', onConfirm: () => handleDelete(r.id), okText: '删除', cancelText: '取消' }, React.createElement(Button, { type: 'link', size: 'small', danger: true, icon: React.createElement(DeleteOutlined) }, '删除'))) },
  ]), [providerInfoMap, testResults, testingId, handleTest, handleEdit, handleDelete]);

  const totalConfigured = keys.filter(k => k.isActive).length;
  const unconfigured = providerData.filter(p => !activeSet.has(p.key));

  return React.createElement('div', { className: 'page-container' },
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12, marginBottom: 24 } },
      [['支持服务商', providerData.length, 'var(--primary-color)'], ['已配置', totalConfigured, 'var(--success-color)'], ['激活中', activeSet.size, 'var(--accent-amber)'], ['未配置', unconfigured.length, unconfigured.length > 0 ? 'var(--error-color)' : 'var(--success-color)']].map(([label, num, color]) => React.createElement(Card, { key: label as string, size: 'small', hoverable: true }, React.createElement('div', { style: { textAlign: 'center' } }, React.createElement('div', { style: { fontSize: 28, fontWeight: 700, color } }, num), React.createElement('div', { style: { fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 } }, label))))
    ),
    unconfigured.length > 0 && React.createElement(Alert, { type: 'warning', showIcon: true, message: `还有 ${unconfigured.length} 个服务商未配置`, description: React.createElement(Space, { wrap: true, size: [4, 4] }, ...unconfigured.map(p => React.createElement(Button, { key: p.key, size: 'small', type: 'dashed', onClick: () => setProviderDetail(p) }, `${p.name} 获取指引`))), style: { marginBottom: 16 } }),
    React.createElement(Card, { size: 'small', style: { marginBottom: 16 }, styles: { body: { padding: '12px 16px' } } },
      React.createElement('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 } },
        React.createElement('span', { style: { fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 } }, '获取API密钥：'),
        React.createElement(Space, { wrap: true, size: [4, 4] }, ...providerData.map(p => React.createElement(Tooltip, { key: p.key, title: p.description }, React.createElement(Button, { size: 'small', type: activeSet.has(p.key) ? 'default' : 'primary', ghost: activeSet.has(p.key), icon: PROVIDER_ICON[p.key] || React.createElement(QuestionCircleOutlined), onClick: () => setProviderDetail(p), style: { color: activeSet.has(p.key) ? PROVIDER_COLORS[p.key] : undefined, borderColor: activeSet.has(p.key) ? PROVIDER_COLORS[p.key] : undefined } }, activeSet.has(p.key) ? p.name : `获取 ${p.name}`))))
      )
    ),
    React.createElement(Card, { title: React.createElement(Space, null, React.createElement(ApiOutlined), React.createElement(TypeWriter, { text: 'API密钥管理', speed: 50 })), extra: React.createElement(Space, null, React.createElement(Select, { allowClear: true, placeholder: '筛选', style: { width: 140 }, value: providerFilter, onChange: setProviderFilter as (v: unknown) => void, options: providerList }), React.createElement(Button, { icon: React.createElement(ReloadOutlined), onClick: () => { fetchKeys(); fetchProviders(); }, loading: loading }, '刷新')) },
      React.createElement(Form, { form, layout: 'vertical', onFinish: handleAdd as (v: unknown) => void, style: { marginBottom: 24 } },
        React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12, alignItems: 'end' } },
          React.createElement(Form.Item, { name: 'provider', label: '提供商', rules: [{ required: true }] }, React.createElement(Select, { placeholder: '选择服务', options: providerList })),
          React.createElement(Form.Item, { name: 'keyName', label: '名称', rules: [{ required: true }] }, React.createElement(Input, { placeholder: '如：主账号' })),
          React.createElement(Form.Item, { name: 'apiKey', label: 'Key', rules: [{ required: true }] }, React.createElement(Input.Password, { placeholder: 'sk-xxx...' })),
          React.createElement(Form.Item, { name: 'apiSecret', label: 'Secret' }, React.createElement(Input.Password, { placeholder: '可选' })),
          React.createElement(Form.Item, { name: 'dailyLimit', label: '日限额' }, React.createElement(InputNumber, { min: 0, placeholder: '不限', style: { width: '100%' } })),
          React.createElement(Form.Item, null, React.createElement(Button, { type: 'primary', htmlType: 'submit', loading: submitting, icon: React.createElement(PlusOutlined), block: true }, '添加'))
        )
      ),
      React.createElement(Divider, { style: { margin: '0 0 16px' } }),
      keys.length === 0
        ? React.createElement('div', { className: 'smart-empty' },
          React.createElement('div', { className: 'empty-icon' }, React.createElement(KeyOutlined, { style: { fontSize: 48, color: 'var(--text-tertiary, #8E8D89)' } })),
          React.createElement('h4', null, '还没有配置API密钥'),
          React.createElement('p', null, '点击上方按钮查看各平台注册指南'),
          React.createElement('div', { className: 'quick-actions' }, ...providerData.slice(0, 3).map(p => React.createElement(Button, { key: p.key, type: 'primary', ghost: true, onClick: () => setProviderDetail(p) }, `${p.name} 获取指引`)))
        )
        : <Table<ApiKey> columns={columns} dataSource={filtered} rowKey="id" loading={loading} pagination={false} scroll={{ x: 900 }} />
    ),
    React.createElement(Modal, { title: React.createElement(TypeWriter, { text: '编辑密钥', speed: 50, delay: 200 }), open: editModalOpen, onOk: handleEditSave, onCancel: () => setEditModalOpen(false), destroyOnHidden: true },
      React.createElement(Form, { form: editForm, layout: 'vertical', style: { marginTop: 16 } },
        React.createElement(Form.Item, { name: 'keyName', label: '名称', rules: [{ required: true }] }, React.createElement(Input)),
        React.createElement(Form.Item, { name: 'apiKey', label: 'Key（留空不修改）' }, React.createElement(Input.Password, { placeholder: '仅更换时填写' })),
        React.createElement(Form.Item, { name: 'apiSecret', label: 'Secret（留空不修改）' }, React.createElement(Input.Password, { placeholder: '仅更换时填写' })),
        React.createElement(Form.Item, { name: 'dailyLimit', label: '日限额' }, React.createElement(InputNumber, { min: 0, style: { width: '100%' } })),
        React.createElement(Form.Item, { name: 'isActive', label: '状态', valuePropName: 'checked' }, React.createElement(Select, { options: [{ value: true, label: '启用' }, { value: false, label: '禁用' }] }))
      )
    ),
    React.createElement(Modal, {
      title: React.createElement(Space, null, providerDetail && PROVIDER_ICON[providerDetail.key], React.createElement(TypeWriter, { text: providerDetail?.name || '', speed: 50, delay: 200 })),
      open: !!providerDetail, onCancel: () => setProviderDetail(null),
      footer: [React.createElement(Button, { key: 'close', onClick: () => setProviderDetail(null) }, '关闭'), React.createElement(Button, { key: 'register', type: 'primary', icon: React.createElement(LinkOutlined), href: providerDetail?.registerUrl || '#', target: '_blank' }, '前往注册')],
      width: 560
    },
      providerDetail && React.createElement('div', null,
        React.createElement('p', { style: { color: 'var(--text-secondary)', marginBottom: 16 } }, providerDetail.description),
        React.createElement('div', { style: { marginBottom: 16 } },
          React.createElement('div', { style: { fontWeight: 600, marginBottom: 8, color: 'var(--text-color)' } }, '所需密钥'),
          React.createElement(Space, null, ...providerDetail.keyFields.map(f => React.createElement(Tag, { key: f, color: 'blue' }, f)))
        ),
        React.createElement('div', { style: { marginBottom: 16 } },
          React.createElement('div', { style: { fontWeight: 600, marginBottom: 8, color: 'var(--text-color)' } }, '支持模型'),
          React.createElement(Space, { wrap: true }, ...providerDetail.models.map(m => React.createElement(Tag, { key: m, color: 'purple' }, m)))
        ),
        React.createElement('div', { style: { marginBottom: 16 } },
          React.createElement('div', { style: { fontWeight: 600, marginBottom: 8, color: 'var(--text-color)' } }, '获取步骤'),
          React.createElement(Steps, { direction: 'vertical', size: 'small', current: -1, items: providerDetail.guideSteps.map((s, i) => ({ title: `第${i + 1}步`, description: s })) })
        ),
        React.createElement(Divider),
        React.createElement(Space, { wrap: true },
          React.createElement(Button, { icon: React.createElement(FileTextOutlined), href: providerDetail.docsUrl, target: '_blank', size: 'small' }, '文档'),
          React.createElement(Button, { icon: React.createElement(LinkOutlined), href: providerDetail.registerUrl, target: '_blank', size: 'small' }, '注册'),
          React.createElement(Button, { icon: React.createElement(DollarOutlined), href: providerDetail.pricingUrl, target: '_blank', size: 'small' }, '定价'),
          React.createElement(Button, { icon: React.createElement(SafetyCertificateOutlined), href: providerDetail.statusUrl, target: '_blank', size: 'small' }, '状态')
        )
      )
    )
  );
};

export default ApiKeysPage;
