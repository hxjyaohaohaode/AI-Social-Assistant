import React, { useEffect, useState, useCallback } from 'react';
import {
  App,
  Card,
  Input,
  Space,
  Spin,
  Empty,
  Button,
  Popconfirm,
  List,
  Tag,
  Typography,
} from 'antd';
import { SearchOutlined, PlusOutlined, DeleteOutlined, AppstoreOutlined } from '@ant-design/icons';
import {
  getAssetCombinations,
  deleteAssetCombination,
} from '@/services/assets';
import type { AssetCombination } from '@/services/assets';
import TypeWriter from '@/components/TypeWriter';
import AssetCombinationFormModal from './AssetCombinationFormModal';
import dayjs from 'dayjs';

const { Text, Paragraph } = Typography;

/**
 * 素材组合预设页面（Task 15 SubTask 15.3）
 *
 * 功能：
 * - 展示当前用户保存的素材组合预设列表
 * - 支持关键词搜索（名称 + 描述）
 * - 创建新组合（Modal 表单：名称/描述/人物/场景/道具/背景/音乐/标签）
 * - 删除组合
 *
 * 设计意图：让用户保存常用的"人物+场景+道具+背景+音乐"组合，
 * 在 AI 创作页（图片/视频生成）可直接调用预设，加速创作流。
 */
const AssetCombinationsPage: React.FC = () => {
  const { message } = App.useApp();

  const [data, setData] = useState<AssetCombination[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [modalVisible, setModalVisible] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getAssetCombinations({
        keyword: keyword || undefined,
        pageSize: 100,
      });
      setData(result.data?.items ?? []);
    } catch {
      message.error('获取素材组合列表失败');
    } finally {
      setLoading(false);
    }
  }, [keyword, message]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSearch = () => {
    fetchData();
  };

  const handleOpenModal = () => {
    setModalVisible(true);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteAssetCombination(id);
      message.success('组合已删除');
      await fetchData();
    } catch (err) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`删除失败：${backendMessage || axiosErr.message || '未知错误'}`);
    }
  };

  return (
    <div className="page-container">
      <Card
        title={<TypeWriter text="素材组合预设" speed={50} />}
        extra={
          <Space>
            <Input
              placeholder="搜索组合..."
              prefix={React.createElement(SearchOutlined)}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onPressEnter={handleSearch}
              style={{ width: 220 }}
              allowClear
            />
            <Button
              type="primary"
              icon={React.createElement(PlusOutlined)}
              onClick={handleOpenModal}
            >
              新建组合
            </Button>
          </Space>
        }
      >
        {loading ? (
          <div style={{ textAlign: 'center', padding: 60 }}>
            <Spin size="large" />
          </div>
        ) : data.length === 0 ? (
          <Empty description="暂无组合预设，点击「新建组合」创建" />
        ) : (
          <List
            dataSource={data}
            renderItem={(item) => (
              <List.Item
                actions={[
                  <Popconfirm
                    key="delete"
                    title="确认删除此组合预设？"
                    onConfirm={() => handleDelete(item.id)}
                    okText="删除"
                    cancelText="取消"
                    okButtonProps={{ danger: true }}
                  >
                    <Button danger size="small" icon={React.createElement(DeleteOutlined)}>
                      删除
                    </Button>
                  </Popconfirm>,
                ]}
              >
                <List.Item.Meta
                  avatar={React.createElement(AppstoreOutlined, { style: { fontSize: 24, color: '#4A6FA5' } })}
                  title={
                    <Space>
                      <Text strong>{item.name}</Text>
                      {item.tags?.map((tag) => (
                        <Tag key={tag}>{tag}</Tag>
                      ))}
                    </Space>
                  }
                  description={
                    <>
                      {item.description && (
                        <Paragraph type="secondary" style={{ marginBottom: 4 }}>
                          {item.description}
                        </Paragraph>
                      )}
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        创建于 {dayjs(item.createdAt).format('YYYY-MM-DD HH:mm')}
                      </Text>
                    </>
                  }
                />
              </List.Item>
            )}
          />
        )}
      </Card>

      <AssetCombinationFormModal
        open={modalVisible}
        onCancel={() => setModalVisible(false)}
        onCreated={async () => {
          setModalVisible(false);
          await fetchData();
        }}
      />
    </div>
  );
};

export default AssetCombinationsPage;
