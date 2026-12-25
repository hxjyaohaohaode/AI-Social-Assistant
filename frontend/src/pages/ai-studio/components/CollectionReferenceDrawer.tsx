import React, { useCallback, useEffect, useState } from 'react';
import { Drawer, List, Tag, Avatar, Typography, Space, Spin, Empty, Button, App } from 'antd';
import { FireOutlined, LinkOutlined } from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import { getCollectionContent, getRecentCollectionContents } from '@/services/collection';
import type { CollectedContent } from '@/services/collection';
import dayjs from 'dayjs';

const { Text } = Typography;

/**
 * 引用采集参考内容抽屉（SubTask 9.3）
 *
 * 设计意图：
 * - 在图片 / 视频 / 文案创作页中复用同一组件，避免三份重复代码
 * - 抽屉展示最近 10 条采集记录，用户选择后将内容追加到 prompt
 * - 通过 URL 参数 fromCollection=xxx 进入页面时，自动拉取记录并预填 prompt
 *
 * 不变量：
 * - onSelect 回调只在用户主动选择时触发，URL 参数预填由 useCollectionReferencePrompt Hook 单独处理
 */

export type CollectionReferenceMode = 'image' | 'video' | 'copy';

interface CollectionReferenceDrawerProps {
  open: boolean;
  onClose: () => void;
  onSelect: (content: CollectedContent) => void;
}

/**
 * 构造预填/追加到 prompt 的参考内容文本。
 * 格式：参考内容：[标题] - [描述]
 * 设计意图：固定前缀让 AI 模型清晰识别"参考内容"边界，避免与用户后续输入混淆。
 */
export function buildCollectionPromptText(content: CollectedContent): string {
  const title = content.title?.trim() || '';
  const description = content.description?.trim() || '';
  if (title && description) {
    return `参考内容：${title} - ${description}`;
  }
  if (title) return `参考内容：${title}`;
  if (description) return `参考内容：${description}`;
  return '';
}

/**
 * Hook：监听 URL 参数 fromCollection，自动拉取采集记录并预填 prompt。
 *
 * 使用方式：在创作页顶层调用 const { referencedContent } = useCollectionReferencePrompt(setPrompt, 'image');
 *
 * 行为：
 * 1. 仅在组件挂载或 fromCollection 参数变化时触发一次
 * 2. 拉取成功后调用 setPrompt 设置预填文本
 * 3. 拉取完成后清除 URL 参数，避免刷新重复触发
 * 4. 拉取失败静默处理（仅提示用户），不阻塞主流程
 */
export function useCollectionReferencePrompt(
  setPrompt: (value: string) => void,
): { referencedContent: CollectedContent | null } {
  const [searchParams, setSearchParams] = useSearchParams();
  const [referencedContent, setReferencedContent] = useState<CollectedContent | null>(null);
  const { message } = App.useApp();

  useEffect(() => {
    const fromCollectionId = searchParams.get('fromCollection');
    if (!fromCollectionId) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await getCollectionContent(fromCollectionId);
        if (cancelled) return;
        const content = res.data;
        if (!content) {
          message.warning('未找到对应的采集记录');
          return;
        }
        const promptText = buildCollectionPromptText(content);
        if (promptText) {
          setPrompt(promptText);
        }
        setReferencedContent(content);
        message.success(`已引用采集记录：${content.title?.slice(0, 16) || '无标题'}`);
        // 清除 URL 参数，避免刷新或返回时再次触发
        const next = new URLSearchParams(searchParams);
        next.delete('fromCollection');
        setSearchParams(next, { replace: true });
      } catch {
        if (!cancelled) message.error('拉取采集记录详情失败');
      }
    })();

    return () => { cancelled = true; };
    // 仅依赖 fromCollection 参数本身，避免重复触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams.get('fromCollection')]);

  return { referencedContent };
}

const platformLabel = (platform: string): string => platform || '未知平台';

const CollectionReferenceDrawer: React.FC<CollectionReferenceDrawerProps> = ({
  open,
  onClose,
  onSelect,
}) => {
  const { message } = App.useApp();
  const [items, setItems] = useState<CollectedContent[]>([]);
  const [loading, setLoading] = useState(false);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getRecentCollectionContents(10);
      setItems(result.data?.items ?? []);
    } catch {
      // 静默失败：辅助功能不阻塞主流程
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadItems();
    }
  }, [open, loadItems]);

  const handleSelect = (content: CollectedContent) => {
    onSelect(content);
    message.success(`已追加采集参考：${content.title?.slice(0, 16) || '无标题'}`);
    onClose();
  };

  return (
    <Drawer
      title={
        <Space>
          <FireOutlined style={{ color: '#e8a838' }} />
          <span>引用采集参考</span>
          <Text type="secondary" style={{ fontSize: 12, fontWeight: 'normal' }}>
            选择记录后将内容追加到提示词
          </Text>
        </Space>
      }
      open={open}
      onClose={onClose}
      width={520}
      extra={
        <Button type="link" onClick={loadItems} loading={loading}>
          刷新
        </Button>
      }
    >
      <Spin spinning={loading}>
        {items.length === 0 && !loading ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂无采集记录，请先前往数据采集模块采集内容"
          />
        ) : (
          <List
            dataSource={items}
            renderItem={(item) => (
              <List.Item
                key={item.id}
                style={{ cursor: 'pointer', padding: '12px 8px', borderRadius: 8 }}
                onClick={() => handleSelect(item)}
              >
                <List.Item.Meta
                  avatar={
                    item.coverUrl
                      ? <Avatar shape="square" size={48} src={item.coverUrl} />
                      : <Avatar shape="square" size={48} icon={<FireOutlined />} />
                  }
                  title={
                    <Space size={8}>
                      <Text ellipsis style={{ maxWidth: 360 }}>
                        {item.title || '(无标题)'}
                      </Text>
                      <Tag>{platformLabel(item.platform)}</Tag>
                      {item.mediaType && <Tag color="blue">{item.mediaType}</Tag>}
                    </Space>
                  }
                  description={
                    <Space direction="vertical" size={2} style={{ width: '100%' }}>
                      <Text type="secondary" ellipsis style={{ maxWidth: 440, fontSize: 12 }}>
                        {item.description || '(无描述)'}
                      </Text>
                      <Space size={12} style={{ fontSize: 11 }}>
                        <Text type="secondary">{item.authorName || '匿名'}</Text>
                        {item.collectedAt && (
                          <Text type="secondary">
                            {dayjs(item.collectedAt).format('YYYY-MM-DD HH:mm')}
                          </Text>
                        )}
                        <LinkOutlined style={{ color: '#4a6fa5' }} />
                        <Text style={{ color: '#4a6fa5' }}>追加到提示词</Text>
                      </Space>
                    </Space>
                  }
                />
              </List.Item>
            )}
          />
        )}
      </Spin>
    </Drawer>
  );
};

export default CollectionReferenceDrawer;
