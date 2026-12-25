import React, { useState, useEffect } from 'react';
import { App, List, Tag, Button, Upload, Space, Spin, Empty, Popconfirm, Typography, Badge } from 'antd';
import { UploadOutlined, RollbackOutlined, CheckCircleOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import {
  getAssetVersions,
  uploadAssetVersion,
  rollbackAssetVersion,
} from '@/services/assets';
import type { Asset } from '@/services/assets';

const { Text } = Typography;

interface AssetVersionHistoryProps {
  asset: Asset;
  /** 版本变化后（上传新版本/回滚）的回调，父组件可用来刷新详情和列表 */
  onVersionChanged?: (newCurrentAsset: Asset) => void;
}

/**
 * 素材版本历史（Task 15 SubTask 15.2）
 *
 * 交互能力：
 * - 展示该素材的所有版本（按 version 倒序）
 * - 当前版本显示"当前版本"徽标
 * - 上传新版本（保留旧版本）
 * - 回滚到任意旧版本（不删除任何版本）
 *
 * 设计意图：
 * - 后端通过 parentAssetId 建立版本链，同一链下仅一条 isCurrent=true
 * - 前端不感知根版本概念，传入任意版本 ID 后端会解析整条版本链
 */
const AssetVersionHistory: React.FC<AssetVersionHistoryProps> = ({ asset, onVersionChanged }) => {
  const { message } = App.useApp();

  const [versions, setVersions] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [rollingBack, setRollingBack] = useState<string | null>(null);

  const fetchVersions = async () => {
    setLoading(true);
    try {
      const result = await getAssetVersions(asset.id);
      setVersions(result.data ?? []);
    } catch (err) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`获取版本历史失败：${backendMessage || axiosErr.message || '未知错误'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVersions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset.id]);

  const handleUploadVersion = async (file: File) => {
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const result = await uploadAssetVersion(asset.id, formData);
      message.success('新版本已上传');
      const newAsset = result.data;
      if (newAsset) {
        onVersionChanged?.(newAsset);
      }
      await fetchVersions();
    } catch (err) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`上传新版本失败：${backendMessage || axiosErr.message || '未知错误'}`);
    } finally {
      setUploading(false);
    }
  };

  const handleRollback = async (targetVersionId: string) => {
    setRollingBack(targetVersionId);
    try {
      const result = await rollbackAssetVersion(asset.id, targetVersionId);
      message.success('已回滚到目标版本');
      const newCurrent = result.data;
      if (newCurrent) {
        onVersionChanged?.(newCurrent);
      }
      await fetchVersions();
    } catch (err) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`回滚失败：${backendMessage || axiosErr.message || '未知错误'}`);
    } finally {
      setRollingBack(null);
    }
  };

  return (
    <Spin spinning={loading || uploading}>
      <div style={{ marginBottom: 16 }}>
        <Upload
          showUploadList={false}
          beforeUpload={(file) => {
            handleUploadVersion(file);
            return false;
          }}
        >
          <Button type="primary" icon={React.createElement(UploadOutlined)} loading={uploading}>
            上传新版本
          </Button>
        </Upload>
      </div>

      {versions.length === 0 && !loading ? (
        <Empty description="暂无版本历史" />
      ) : (
        <List
          dataSource={versions}
          renderItem={(item) => (
            <List.Item
              actions={
                item.isCurrent
                  ? undefined
                  : [
                      <Popconfirm
                        key="rollback"
                        title="确认回滚到此版本？"
                        description="当前版本将被设为非当前，目标版本成为当前版本。不会删除任何版本。"
                        onConfirm={() => handleRollback(item.id)}
                        okText="回滚"
                        cancelText="取消"
                      >
                        <Button
                          size="small"
                          icon={React.createElement(RollbackOutlined)}
                          loading={rollingBack === item.id}
                        >
                          回滚到此版本
                        </Button>
                      </Popconfirm>,
                    ]
              }
            >
              <List.Item.Meta
                avatar={
                  item.isCurrent ? (
                    <Badge status="processing" text={<Text strong>当前</Text>} />
                  ) : (
                    <Tag>v{item.version}</Tag>
                  )
                }
                title={
                  <Space>
                    <span>{item.fileName}</span>
                    {item.isCurrent && <CheckCircleOutlined style={{ color: '#3D7A6E' }} />}
                  </Space>
                }
                description={
                  <Text type="secondary">
                    {dayjs(item.createdAt).format('YYYY-MM-DD HH:mm:ss')} · {formatFileSize(item.fileSize)}
                  </Text>
                }
              />
            </List.Item>
          )}
        />
      )}
    </Spin>
  );
};

const formatFileSize = (bytes: number): string => {
  if (!bytes) return '未知';
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
};

export default AssetVersionHistory;
