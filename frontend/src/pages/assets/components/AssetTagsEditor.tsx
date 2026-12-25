import React, { useState, useEffect } from 'react';
import { App, Tag, Input, Button, Space, Spin } from 'antd';
import { PlusOutlined, SaveOutlined } from '@ant-design/icons';
import { updateAssetTags } from '@/services/assets';
import type { Asset } from '@/services/assets';

interface AssetTagsEditorProps {
  asset: Asset;
  /** 标签保存成功后的回调，父组件可用来刷新列表 */
  onSaved?: (tags: string[]) => void;
}

/**
 * 素材标签编辑器（Task 15 SubTask 15.2）
 *
 * 交互能力：
 * - 展示当前标签（closable，点击 × 移除）
 * - 输入框添加新标签（回车或点击 + 按钮）
 * - 保存按钮调用 PUT /assets/:id/tags 覆盖式更新
 *
 * 设计意图：覆盖式更新而非增量，避免客户端与服务端状态不一致。
 * 标签不自动保存，需用户显式点击"保存"按钮，避免误操作。
 */
const AssetTagsEditor: React.FC<AssetTagsEditorProps> = ({ asset, onSaved }) => {
  const { message } = App.useApp();

  const [tags, setTags] = useState<string[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [saving, setSaving] = useState(false);

  // 同步外部 asset 变化（如切换抽屉的 asset）
  useEffect(() => {
    setTags(asset.tags || []);
    setInputValue('');
  }, [asset.id, asset.tags]);

  const handleAddTag = () => {
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    if (tags.includes(trimmed)) {
      message.warning(`标签 "${trimmed}" 已存在`);
      return;
    }
    setTags([...tags, trimmed]);
    setInputValue('');
  };

  const handleRemoveTag = (removedTag: string) => {
    setTags(tags.filter((t) => t !== removedTag));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateAssetTags(asset.id, tags);
      message.success('标签已保存');
      onSaved?.(tags);
    } catch (err) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`保存失败：${backendMessage || axiosErr.message || '未知错误'}`);
    } finally {
      setSaving(false);
    }
  };

  const hasChanges = JSON.stringify(tags) !== JSON.stringify(asset.tags || []);

  return (
    <Spin spinning={saving}>
      <div style={{ marginBottom: 16 }}>
        <Space size={[8, 8]} wrap>
          {tags.length === 0 && <span style={{ color: '#8E8D89' }}>暂无标签</span>}
          {tags.map((tag) => (
            <Tag
              key={tag}
              closable
              onClose={(e) => {
                e.preventDefault();
                handleRemoveTag(tag);
              }}
              style={{ padding: '2px 8px' }}
            >
              {tag}
            </Tag>
          ))}
        </Space>
      </div>
      <Space.Compact style={{ width: '100%', marginBottom: 16 }}>
        <Input
          placeholder="输入标签后回车或点击添加"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onPressEnter={handleAddTag}
          prefix={<PlusOutlined style={{ color: '#B5B4B0' }} />}
        />
        <Button onClick={handleAddTag} disabled={!inputValue.trim()}>
          添加
        </Button>
      </Space.Compact>
      <Button
        type="primary"
        icon={React.createElement(SaveOutlined)}
        onClick={handleSave}
        disabled={!hasChanges}
        loading={saving}
      >
        保存标签
      </Button>
    </Spin>
  );
};

export default AssetTagsEditor;
