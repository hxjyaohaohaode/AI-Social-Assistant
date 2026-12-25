import React, { useEffect, useState, useCallback } from 'react';
import { Modal, Table, Input, Spin, Empty, App } from 'antd';
import { getAssets } from '@/services/assets';
import type { Asset, AssetListParams } from '@/services/assets';

interface AssetPickerModalProps {
  visible: boolean;
  onCancel: () => void;
  onOk: (assets: Asset[]) => void;
}

const AssetPickerModal: React.FC<AssetPickerModalProps> = ({ visible, onCancel, onOk }) => {
  const { message } = App.useApp();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [keyword, setKeyword] = useState('');

  const loadAssets = useCallback(async (params?: AssetListParams) => {
    setLoading(true);
    try {
      const result = await getAssets({ page: 1, pageSize: 50, ...params });
      setAssets(result.data?.items ?? []);
    } catch {
      setAssets([]);
      message.error('加载素材列表失败');
    } finally {
      setLoading(false);
    }
  }, [message]);

  useEffect(() => {
    if (visible) {
      setSelectedRowKeys([]);
      loadAssets();
    }
  }, [visible, loadAssets]);

  const handleSearch = (value: string) => {
    setKeyword(value);
    loadAssets({ keyword: value || undefined });
  };

  const handleOk = () => {
    const selected = assets.filter((a) => selectedRowKeys.includes(a.id));
    onOk(selected);
  };

  const columns = [
    { title: '文件名', dataIndex: 'fileName', key: 'fileName', ellipsis: true },
    { title: '类型', dataIndex: 'fileType', key: 'fileType', width: 100 },
    { title: '大小', dataIndex: 'fileSize', key: 'fileSize', width: 100, render: (v: number) => `${(v / 1024).toFixed(1)} KB` },
  ];

  return (
    <Modal
      title="选择素材"
      open={visible}
      onCancel={onCancel}
      onOk={handleOk}
      width={720}
      okText="确定"
      cancelText="取消"
    >
      <Input.Search
        placeholder="搜索素材名称"
        value={keyword}
        onChange={(e) => handleSearch(e.target.value)}
        style={{ marginBottom: 16 }}
        allowClear
      />
      <Spin spinning={loading}>
        {assets.length === 0 && !loading ? (
          <Empty description="暂无素材" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <Table
            columns={columns}
            dataSource={assets}
            rowKey="id"
            size="small"
            pagination={{ pageSize: 10 }}
            rowSelection={{
              type: 'checkbox',
              selectedRowKeys,
              onChange: setSelectedRowKeys,
            }}
          />
        )}
      </Spin>
    </Modal>
  );
};

export default AssetPickerModal;
