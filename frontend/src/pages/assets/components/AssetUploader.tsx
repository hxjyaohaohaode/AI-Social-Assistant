import React, { useState } from 'react';
import { App, Upload, Button, Segmented, Space } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { uploadAsset } from '@/services/assets';

/**
 * 素材分类选项（Task 15 SubTask 15.1）
 *
 * 设计意图：与后端 CATEGORY_KEYWORD_DICT 对齐，让用户可显式指定分类。
 * 'auto' 表示交由后端按文件名关键词推断（inferCategory）。
 */
const CATEGORY_OPTIONS = [
  { label: '自动', value: 'auto' },
  { label: '人物', value: 'character' },
  { label: '场景', value: 'scene' },
  { label: '道具', value: 'prop' },
  { label: '背景', value: 'background' },
  { label: '音乐', value: 'music' },
];

type CategoryValue = typeof CATEGORY_OPTIONS[number]['value'];

interface AssetUploaderProps {
  type: 'image' | 'video';
  onSuccess?: () => void;
  /**
   * 是否显示分类选择器（Task 15 SubTask 15.1）
   * 默认 false，保持向后兼容；images/videos 页面可启用以支持手动分类。
   */
  showCategorySelector?: boolean;
}

const AssetUploader: React.FC<AssetUploaderProps> = ({ type, onSuccess, showCategorySelector = false }) => {
  const { message } = App.useApp();

  const [uploading, setUploading] = useState(false);
  const [category, setCategory] = useState<CategoryValue>('auto');

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('type', type);
      // 'auto' 时不传 category，让后端按文件名关键词推断
      const options = category !== 'auto' ? { category } : undefined;
      await uploadAsset(formData, options);
      message.success('上传成功');
      onSuccess?.();
    } catch {
      message.error('上传失败');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Space>
      {showCategorySelector && (
        <Segmented
          size="small"
          value={category}
          onChange={(val) => setCategory(val as CategoryValue)}
          options={CATEGORY_OPTIONS}
        />
      )}
      <Upload
        accept={type === 'image' ? 'image/*' : 'video/*'}
        showUploadList={false}
        beforeUpload={(file) => {
          handleUpload(file);
          return false;
        }}
      >
        <Button type="primary" icon={React.createElement(PlusOutlined)} loading={uploading}>
          上传{type === 'image' ? '图片' : '视频'}
        </Button>
      </Upload>
    </Space>
  );
};

export default AssetUploader;
