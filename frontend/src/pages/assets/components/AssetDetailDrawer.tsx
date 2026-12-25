import React, { useState } from 'react';
import {
  App, Drawer, Descriptions, Tag, Image, Button, Space, Popconfirm, Tabs } from 'antd';
import {
  DownloadOutlined,
  DeleteOutlined,
  SendOutlined,
  InfoCircleOutlined,
  TagOutlined,
HistoryOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import type { Asset } from '@/services/assets';
import { deleteAsset } from '@/services/assets';
import { createContent } from '@/services/content';
import { fetchWithTimeout } from '@/utils/fetch-with-timeout';
import dayjs from 'dayjs';
import AssetTagsEditor from './AssetTagsEditor';
import AssetVersionHistory from './AssetVersionHistory';

interface AssetDetailDrawerProps {
  visible: boolean;
  asset: Asset | null;
  onClose: () => void;
  /** 删除成功后的回调，父组件可用来刷新列表 */
  onDeleted?: () => void;
  /** 资产字段更新后的回调（如标签保存、版本回滚），父组件可用来刷新列表 */
  onAssetUpdated?: (asset: Asset) => void;
}

const formatFileSize = (bytes: number): string => {
  if (!bytes) return '未知';
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
};

/**
 * 素材详情抽屉（Task 15 SubTask 15.2 扩展）
 *
 * 三 Tab 设计：
 * 1. 详情：基本信息 + 预览（原有功能保留）
 * 2. 标签：标签编辑器（增删改 + 保存）
 * 3. 版本历史：版本列表 + 上传新版本 + 回滚
 *
 * 顶部操作区保留：下载 / 发布 / 删除
 */
const AssetDetailDrawer: React.FC<AssetDetailDrawerProps> = ({
  visible,
  asset,
  onClose,
  onDeleted,
  onAssetUpdated,
}) => {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [downloading, setDownloading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [activeTab, setActiveTab] = useState('details');

  if (!asset) return null;

  /** fetch 资源为 Blob（用于下载）；2026-08-22：改用带超时封装，避免网络异常时永久挂起 */
  const fetchAssetBlob = async (url: string): Promise<Blob> => {
    // 素材可能为较大视频文件，放宽至 60s
    const res = await fetchWithTimeout(url, { credentials: 'include' }, 60000);
    if (!res.ok) throw new Error(`资源获取失败：${res.status}`);
    return res.blob();
  };

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const blob = await fetchAssetBlob(asset.url);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = asset.fileName || `asset-${asset.id}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(objectUrl);
      message.success('下载已开始');
    } catch (err) {
      window.open(asset.url, '_blank', 'noopener,noreferrer');
      const errMsg = err instanceof Error ? err.message : '未知错误';
      message.warning(`直接下载失败（${errMsg}），已在新窗口打开`);
    } finally {
      setDownloading(false);
    }
  };

  /** 发布：根据素材类型创建内容草稿，再跳转发布页选账号 */
  const handlePublish = async () => {
    setPublishing(true);
    try {
      const contentType =
        asset.fileType === 'video' ? 'video' : asset.fileType === 'image' ? 'image' : 'article';
      const contentResult = await createContent({
        title: asset.fileName || `素材 ${asset.id.slice(0, 8)}`,
        body: '',
        contentType,
        metadata: {
          assetId: asset.id,
          assetUrl: asset.url,
          fileSize: asset.fileSize,
          mimeType: asset.mimeType,
          width: asset.width,
          height: asset.height,
          duration: asset.duration,
          source: 'assets',
        },
      });
      const contentId = contentResult.data?.id;
      if (contentId) {
        message.success('内容已保存，即将跳转到发布页面');
        navigate('/matrix/publish', { state: { preselectedContentId: contentId } });
      } else {
        message.error('内容保存失败：未获取到内容 ID');
      }
    } catch (err) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`发布准备失败：${backendMessage || axiosErr.message || '未知错误'}`);
    } finally {
      setPublishing(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteAsset(asset.id);
      message.success('素材已删除');
      onClose();
      onDeleted?.();
    } catch (err) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`删除失败：${backendMessage || axiosErr.message || '未知错误'}`);
    } finally {
      setDeleting(false);
    }
  };

  /** 标签保存成功后通知父组件刷新 */
  const handleTagsSaved = (tags: string[]) => {
    onAssetUpdated?.({ ...asset, tags });
  };

  /** 版本变化后通知父组件刷新 */
  const handleVersionChanged = (newCurrentAsset: Asset) => {
    onAssetUpdated?.(newCurrentAsset);
  };

  const tabItems = [
    {
      key: 'details',
      label: (
        <span>
          {React.createElement(InfoCircleOutlined)}
          <span style={{ marginLeft: 6 }}>详情</span>
        </span>
      ),
      children: (
        <>
          <div style={{ marginBottom: 16, textAlign: 'center' }}>
            {asset.fileType === 'image' ? (
              <Image src={asset.url} alt={asset.fileName} style={{ maxWidth: '100%', maxHeight: 300 }} />
            ) : (
              <video src={asset.url} controls style={{ width: '100%', maxHeight: 300 }} />
            )}
          </div>
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label="类型">
              <Tag>{asset.fileType}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label="格式">{asset.mimeType}</Descriptions.Item>
            <Descriptions.Item label="大小">{formatFileSize(asset.fileSize)}</Descriptions.Item>
            {asset.width && (
              <Descriptions.Item label="尺寸">
                {asset.width}×{asset.height}
              </Descriptions.Item>
            )}
            {asset.duration && <Descriptions.Item label="时长">{asset.duration}秒</Descriptions.Item>}
            {asset.category && (
              <Descriptions.Item label="分类">
                <Tag color="blue">{asset.category}</Tag>
              </Descriptions.Item>
            )}
            <Descriptions.Item label="标签">
              {asset.tags?.length > 0
                ? asset.tags.map((tag) => <Tag key={tag}>{tag}</Tag>)
                : <span style={{ color: '#8E8D89' }}>暂无标签</span>}
            </Descriptions.Item>
            {asset.version !== undefined && (
              <Descriptions.Item label="版本">v{asset.version}</Descriptions.Item>
            )}
            <Descriptions.Item label="上传时间">
              {dayjs(asset.createdAt).format('YYYY-MM-DD HH:mm')}
            </Descriptions.Item>
          </Descriptions>
        </>
      ),
    },
    {
      key: 'tags',
      label: (
        <span>
          {React.createElement(TagOutlined)}
          <span style={{ marginLeft: 6 }}>标签</span>
        </span>
      ),
      children: <AssetTagsEditor asset={asset} onSaved={handleTagsSaved} />,
    },
    {
      key: 'versions',
      label: (
        <span>
          {React.createElement(HistoryOutlined)}
          <span style={{ marginLeft: 6 }}>版本历史</span>
        </span>
      ),
      children: <AssetVersionHistory asset={asset} onVersionChanged={handleVersionChanged} />,
    },
  ];

  return (
    <Drawer
      title={asset.fileName}
      open={visible}
      onClose={onClose}
      width={520}
      destroyOnClose
      extra={
        <Space>
          <Button
            icon={React.createElement(DownloadOutlined)}
            loading={downloading}
            onClick={handleDownload}
          >
            下载
          </Button>
          <Button
            type="primary"
            icon={React.createElement(SendOutlined)}
            loading={publishing}
            onClick={handlePublish}
          >
            发布
          </Button>
          <Popconfirm
            title="确认删除此素材？"
            description="删除后无法恢复"
            onConfirm={handleDelete}
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true }}
          >
            <Button danger icon={React.createElement(DeleteOutlined)} loading={deleting}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      }
    >
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        items={tabItems}
        destroyInactiveTabPane
      />
    </Drawer>
  );
};

export default AssetDetailDrawer;
