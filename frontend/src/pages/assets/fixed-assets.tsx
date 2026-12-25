import React, { useEffect, useState, useCallback } from 'react';
import { App, Card, Input, Space, Spin, Button, Select, Tag, Row, Col, Image, Dropdown, Modal, Form, Typography, Segmented } from 'antd';
import { SearchOutlined, PlusOutlined, DeleteOutlined, EditOutlined, HistoryOutlined, SwapOutlined, MoreOutlined, EyeOutlined, EyeInvisibleOutlined } from '@ant-design/icons';
import { getFixedAssets, deleteFixedAsset, updateFixedAssetMeta } from '@/services/assets';
import type { FixedAsset } from '@/services/assets';
import TypeWriter from '@/components/TypeWriter';
import EmptyState from '@/components/EmptyState';
import FixedAssetUploadModal from './components/FixedAssetUploadModal';
import FixedAssetVersionsDrawer from './components/FixedAssetVersionsDrawer';

const { Text } = Typography;

const CATEGORY_CONFIG: Record<string, { label: string; color: string }> = {
  character: { label: '人物', color: '#4A6FA5' },
  scene: { label: '场景', color: '#3D7A6E' },
  prop: { label: '道具', color: '#8B6210' },
  background: { label: '背景', color: '#6B5B95' },
  music: { label: '音乐', color: '#5B7DB1' },
};

const CATEGORY_TABS = [
  { label: '全部', value: 'all' }, { label: '人物', value: 'character' },
  { label: '场景', value: 'scene' }, { label: '道具', value: 'prop' },
  { label: '背景', value: 'background' }, { label: '音乐', value: 'music' },
];

/** 提取后端错误信息 */
const extractErr = (err: unknown): string => {
  const e = err as { response?: { data?: { message?: string } }; message?: string };
  return e.response?.data?.message || e.message || '未知错误';
};

/** 固定素材管理页面（Task 33 SubTask 33.6） */
const FixedAssetsPage: React.FC = () => {
  const { message } = App.useApp();
  const [data, setData] = useState<FixedAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [uploadVisible, setUploadVisible] = useState(false);
  const [uploadMode, setUploadMode] = useState<'create' | 'replace'>('create');
  const [replaceTarget, setReplaceTarget] = useState<FixedAsset | null>(null);
  const [versionsVisible, setVersionsVisible] = useState(false);
  const [versionsTarget, setVersionsTarget] = useState<FixedAsset | null>(null);
  const [editVisible, setEditVisible] = useState(false);
  const [editTarget, setEditTarget] = useState<FixedAsset | null>(null);
  const [editForm] = Form.useForm();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getFixedAssets({
        category: activeCategory !== 'all' ? activeCategory : undefined,
        keyword: keyword || undefined,
        pageSize: 200,
      });
      setData(result.data?.items ?? []);
    } catch {
      message.error('获取固定素材列表失败');
    } finally {
      setLoading(false);
    }
  }, [activeCategory, keyword, message]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleToggleActive = async (asset: FixedAsset) => {
    try {
      await updateFixedAssetMeta(asset.id, { isActive: !asset.isActive });
      message.success(asset.isActive ? '已禁用' : '已启用');
      await fetchData();
    } catch (err) { message.error(`操作失败：${extractErr(err)}`); }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteFixedAsset(id);
      message.success('素材已删除（含所有版本）');
      await fetchData();
    } catch (err) { message.error(`删除失败：${extractErr(err)}`); }
  };

  const handleEditSave = async () => {
    if (!editTarget) return;
    try {
      const values = await editForm.validateFields();
      await updateFixedAssetMeta(editTarget.id, values);
      message.success('素材信息已更新');
      setEditVisible(false);
      await fetchData();
    } catch (err) {
      if (err instanceof Error && err.message.includes('validate')) return;
      message.error(`更新失败：${extractErr(err)}`);
    }
  };

  const renderActions = (asset: FixedAsset) => [
    { key: 'replace', label: '替换（新版本）', icon: React.createElement(SwapOutlined) },
    { key: 'versions', label: '版本历史', icon: React.createElement(HistoryOutlined) },
    { key: 'edit', label: '编辑信息', icon: React.createElement(EditOutlined) },
    { key: 'toggle', label: asset.isActive ? '禁用' : '启用', icon: React.createElement(asset.isActive ? EyeInvisibleOutlined : EyeOutlined) },
    { type: 'divider' as const },
    { key: 'delete', label: '删除', icon: React.createElement(DeleteOutlined), danger: true },
  ];

  const handleActionClick = (key: string, asset: FixedAsset) => {
    switch (key) {
      case 'replace': setReplaceTarget(asset); setUploadMode('replace'); setUploadVisible(true); break;
      case 'versions': setVersionsTarget(asset); setVersionsVisible(true); break;
      case 'edit':
        setEditTarget(asset);
        editForm.setFieldsValue({ name: asset.name, adaptation: asset.adaptation, description: asset.description, tags: asset.tags });
        setEditVisible(true); break;
      case 'toggle': handleToggleActive(asset); break;
      case 'delete':
        Modal.confirm({
          title: '确认删除此固定素材？',
          content: '将删除该素材的所有版本，且不可恢复。',
          okText: '删除', cancelText: '取消', okButtonProps: { danger: true },
          onOk: () => handleDelete(asset.id),
        }); break;
    }
  };

  return (
    <div className="page-container">
      <Card
        title={<TypeWriter text="固定素材管理" speed={50} />}
        extra={
          <Space wrap>
            <Input placeholder="搜索素材..." prefix={React.createElement(SearchOutlined)} value={keyword}
              onChange={(e) => setKeyword(e.target.value)} onPressEnter={fetchData} style={{ width: 200 }} allowClear />
            <Button type="primary" icon={React.createElement(PlusOutlined)}
              onClick={() => { setUploadMode('create'); setUploadVisible(true); }}>上传素材</Button>
          </Space>
        }
      >
        <Segmented value={activeCategory} onChange={(val) => setActiveCategory(val as string)}
          options={CATEGORY_TABS} style={{ marginBottom: 16 }} />
        {loading ? (
          <div style={{ textAlign: 'center', padding: 60 }}><Spin size="large" /></div>
        ) : data.length === 0 ? (
          <EmptyState type="asset" description="暂无固定素材，点击「上传素材」添加" retryText="刷新" onRetry={fetchData} />
        ) : (
          <Row gutter={[16, 16]}>
            {data.map((asset) => {
              const cat = CATEGORY_CONFIG[asset.category] || { label: asset.category, color: '#8E8D89' };
              return (
                <Col key={asset.id} xs={24} sm={12} md={8} lg={6}>
                  <Card hoverable size="small"
                    style={{ opacity: asset.isActive ? 1 : 0.55, transition: 'all 0.3s cubic-bezier(0.22, 1, 0.36, 1)' }}
                    cover={
                      asset.thumbnailUrl || asset.url ? (
                        <Image src={asset.thumbnailUrl || asset.url} alt={asset.name}
                          style={{ height: 160, objectFit: 'cover' }} preview={false} />
                      ) : (
                        <div style={{ height: 160, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F2F1ED' }}>
                          <Text type="secondary">{cat.label}</Text>
                        </div>
                      )
                    }
                    actions={[
                      <Dropdown key="more" trigger={['click']}
                        menu={{ items: renderActions(asset), onClick: ({ key }) => handleActionClick(key, asset) }}>
                        <Button type="text" icon={React.createElement(MoreOutlined)} />
                      </Dropdown>,
                    ]}
                  >
                    <Card.Meta
                      title={<Text strong ellipsis style={{ maxWidth: 120 }}>{asset.name}</Text>}
                      description={
                        <Space size={4} wrap>
                          <Tag color={cat.color}>{cat.label}</Tag>
                          {asset.adaptation && <Tag>{asset.adaptation}</Tag>}
                          <Tag style={{ margin: 0 }}>v{asset.version}</Tag>
                          {!asset.isActive && <Tag color="default">已禁用</Tag>}
                        </Space>
                      }
                    />
                  </Card>
                </Col>
              );
            })}
          </Row>
        )}
      </Card>

      <FixedAssetUploadModal visible={uploadVisible} mode={uploadMode} assetId={replaceTarget?.id}
        originalName={replaceTarget?.name}
        onClose={() => { setUploadVisible(false); setReplaceTarget(null); }}
        onSuccess={() => { setUploadVisible(false); setReplaceTarget(null); fetchData(); }} />

      <FixedAssetVersionsDrawer visible={versionsVisible} assetId={versionsTarget?.id ?? null}
        assetName={versionsTarget?.name}
        onClose={() => { setVersionsVisible(false); setVersionsTarget(null); }}
        onRollbackSuccess={fetchData} />

      <Modal title="编辑素材信息" open={editVisible} onOk={handleEditSave} onCancel={() => setEditVisible(false)}
        okText="保存" cancelText="取消" width={480} destroyOnClose>
        <Form form={editForm} layout="vertical">
          <Form.Item name="name" label="名称" rules={[{ required: true, message: '请输入名称' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="adaptation" label="适应情况">
            <Input placeholder="如：古装、室内、欢快" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item name="tags" label="标签">
            <Select mode="tags" placeholder="输入标签后回车" tokenSeparators={[',']} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default FixedAssetsPage;
