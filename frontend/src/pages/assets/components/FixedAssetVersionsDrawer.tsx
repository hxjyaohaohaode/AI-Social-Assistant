import React, { useEffect, useState } from 'react';
import {
  App,
  Drawer,
  List,
  Tag,
  Button,
  Spin,
  Popconfirm,
  Typography,
  Image,
} from 'antd';
import { HistoryOutlined, RollbackOutlined } from '@ant-design/icons';
import { getFixedAssetVersions, rollbackFixedAsset } from '@/services/assets';
import type { FixedAsset } from '@/services/assets';
import dayjs from 'dayjs';

const { Text, Paragraph } = Typography;

interface FixedAssetVersionsDrawerProps {
  visible: boolean;
  assetId: string | null;
  assetName?: string;
  onClose: () => void;
  /** 回滚成功后回调，父组件刷新列表 */
  onRollbackSuccess?: () => void;
}

/**
 * 固定素材版本历史抽屉（Task 33 SubTask 33.6）
 *
 * 展示同一 parentId 版本链下的所有版本，支持回滚到指定版本。
 * 回滚不会删除任何版本，仅切换 isCurrent 标记。
 */
const FixedAssetVersionsDrawer: React.FC<FixedAssetVersionsDrawerProps> = ({
  visible,
  assetId,
  assetName,
  onClose,
  onRollbackSuccess,
}) => {
  const { message } = App.useApp();
  const [versions, setVersions] = useState<FixedAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !assetId) return;
    const fetchVersions = async () => {
      setLoading(true);
      try {
        const result = await getFixedAssetVersions(assetId);
        setVersions(result.data ?? []);
      } catch {
        message.error('获取版本历史失败');
      } finally {
        setLoading(false);
      }
    };
    fetchVersions();
  }, [visible, assetId, message]);

  const handleRollback = async (targetId: string) => {
    if (!assetId) return;
    setRollingBackId(targetId);
    try {
      await rollbackFixedAsset(assetId, targetId);
      message.success('已回滚到指定版本');
      onRollbackSuccess?.();
      // 刷新版本列表
      const result = await getFixedAssetVersions(assetId);
      setVersions(result.data ?? []);
    } catch (err) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`回滚失败：${backendMessage || axiosErr.message || '未知错误'}`);
    } finally {
      setRollingBackId(null);
    }
  };

  return (
    <Drawer
      title={
        <span>
          {React.createElement(HistoryOutlined, { style: { marginRight: 8 } })}
          版本历史{assetName ? ` - ${assetName}` : ''}
        </span>
      }
      open={visible}
      onClose={onClose}
      width={480}
    >
      {loading ? (
        <div style={{ textAlign: 'center', padding: 60 }}>
          <Spin size="large" />
        </div>
      ) : versions.length === 0 ? (
        <Text type="secondary">暂无版本记录</Text>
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
                        description="回滚后此版本将成为当前版本，其他版本不会被删除。"
                        onConfirm={() => handleRollback(item.id)}
                        okText="回滚"
                        cancelText="取消"
                      >
                        <Button
                          size="small"
                          icon={React.createElement(RollbackOutlined)}
                          loading={rollingBackId === item.id}
                        >
                          回滚
                        </Button>
                      </Popconfirm>,
                    ]
              }
            >
              <List.Item.Meta
                avatar={
                  item.thumbnailUrl ? (
                    <Image
                      src={item.thumbnailUrl}
                      width={56}
                      height={56}
                      style={{ objectFit: 'cover', borderRadius: 8 }}
                      preview={false}
                    />
                  ) : undefined
                }
                title={
                  <span>
                    <Text strong>v{item.version}</Text>
                    {item.isCurrent && (
                      <Tag color="green" style={{ marginLeft: 8 }}>
                        当前版本
                      </Tag>
                    )}
                  </span>
                }
                description={
                  <>
                    <Paragraph
                      type="secondary"
                      style={{ marginBottom: 4, fontSize: 12 }}
                    >
                      {dayjs(item.createdAt).format('YYYY-MM-DD HH:mm:ss')}
                      {item.uploadedBy ? ` · ${item.uploadedBy}` : ''}
                    </Paragraph>
                    {item.description && (
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {item.description}
                      </Text>
                    )}
                  </>
                }
              />
            </List.Item>
          )}
        />
      )}
    </Drawer>
  );
};

export default FixedAssetVersionsDrawer;
