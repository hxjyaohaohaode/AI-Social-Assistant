import React, { useState, useMemo } from 'react';
import { App, Modal, Form, Input, Select, Upload, Button } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import {
  uploadFixedAsset,
  replaceFixedAsset,
} from '@/services/assets';
import type { UploadFixedAssetOptions } from '@/services/assets';

/**
 * 固定素材分类与适应情况配置（Task 33 SubTask 33.6）
 *
 * 设计意图：adaptation 是 category 的子分类，按"适应情况"对素材进行细分，
 * 便于 AI 创作时按场景精准匹配（如"古装人物"匹配"古风场景"）。
 */
const CATEGORY_OPTIONS = [
  { label: '人物', value: 'character' },
  { label: '场景', value: 'scene' },
  { label: '道具', value: 'prop' },
  { label: '背景', value: 'background' },
  { label: '音乐', value: 'music' },
];

const ADAPTATIONS: Record<string, string[]> = {
  character: ['古装', '现代', '卡通', '写实', '二次元', 'Q版'],
  scene: ['室内', '室外', '虚拟', '自然', '都市', '古风'],
  prop: ['实用', '装饰', '象征', '功能'],
  background: ['静态', '动态', '渐变', '纹理', '纯色'],
  music: ['欢快', '舒缓', '激昂', '抒情', '电子', '古风'],
};

interface FixedAssetUploadModalProps {
  visible: boolean;
  /** 'create' 新建 | 'replace' 替换（创建新版本） */
  mode: 'create' | 'replace';
  /** 替换模式下的目标素材 ID */
  assetId?: string;
  /** 替换模式下预填的名称（仅展示） */
  originalName?: string;
  onClose: () => void;
  onSuccess: () => void;
}

/**
 * 固定素材上传 / 替换弹窗
 *
 * create 模式：完整表单（名称/分类/适应情况/标签/描述/文件）
 * replace 模式：仅文件 + 描述（分类信息继承自原素材，后端自动处理版本递增）
 */
const FixedAssetUploadModal: React.FC<FixedAssetUploadModalProps> = ({
  visible,
  mode,
  assetId,
  originalName,
  onClose,
  onSuccess,
}) => {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isReplace = mode === 'replace';

  // Form.useWatch 必须在组件顶层调用，不能放在 useMemo 内部
  const watchedCategory = Form.useWatch('category', form);
  const adaptationOptions = useMemo(() => {
    if (!watchedCategory || !ADAPTATIONS[watchedCategory]) return [];
    return ADAPTATIONS[watchedCategory].map((a) => ({ label: a, value: a }));
  }, [watchedCategory]);

  const handleCategoryChange = () => {
    form.setFieldValue('adaptation', undefined);
  };

  const resetState = () => {
    form.resetFields();
    setFile(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleSubmit = async () => {
    if (!file) {
      message.warning('请选择文件');
      return;
    }
    try {
      const values = await form.validateFields();
      setSubmitting(true);
      const formData = new FormData();
      formData.append('file', file);

      if (isReplace && assetId) {
        await replaceFixedAsset(assetId, formData);
        message.success('素材已替换，新版本已创建');
      } else {
        const options: UploadFixedAssetOptions = {
          name: values.name,
          category: values.category,
          adaptation: values.adaptation,
          tags: values.tags,
          description: values.description,
        };
        await uploadFixedAsset(formData, options);
        message.success('固定素材上传成功');
      }
      resetState();
      onSuccess();
    } catch (err) {
      if (err instanceof Error && err.message.includes('validate')) return;
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`操作失败：${backendMessage || axiosErr.message || '未知错误'}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={isReplace ? `替换素材${originalName ? ` - ${originalName}` : ''}` : '上传固定素材'}
      open={visible}
      onOk={handleSubmit}
      onCancel={handleClose}
      confirmLoading={submitting}
      okText={isReplace ? '替换' : '上传'}
      cancelText="取消"
      width={520}
      destroyOnClose
    >
      <Form form={form} layout="vertical">
        {!isReplace && (
          <>
            <Form.Item
              name="name"
              label="素材名称"
              rules={[{ required: true, message: '请输入素材名称' }]}
            >
              <Input placeholder="如：古风少女·青衣" />
            </Form.Item>
            <Form.Item
              name="category"
              label="分类"
              rules={[{ required: true, message: '请选择分类' }]}
            >
              <Select
                placeholder="选择素材大类"
                options={CATEGORY_OPTIONS}
                onChange={handleCategoryChange}
              />
            </Form.Item>
            <Form.Item name="adaptation" label="适应情况">
              <Select
                placeholder="按适应情况细分（可选）"
                options={adaptationOptions}
                allowClear
              />
            </Form.Item>
            <Form.Item name="tags" label="标签">
              <Select mode="tags" placeholder="输入标签后回车" tokenSeparators={[',']} />
            </Form.Item>
          </>
        )}
        <Form.Item name="description" label="描述">
          <Input.TextArea
            placeholder={isReplace ? '新版本次的变更说明（可选）' : '素材描述（可选）'}
            rows={2}
          />
        </Form.Item>
        <Form.Item label="文件" required>
          <Upload
            showUploadList
            maxCount={1}
            beforeUpload={(f) => {
              setFile(f);
              return false;
            }}
            onRemove={() => setFile(null)}
            fileList={file ? [{ uid: '-1', name: file.name, status: 'done' }] : []}
          >
            <Button icon={React.createElement(UploadOutlined)}>选择文件</Button>
          </Upload>
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default FixedAssetUploadModal;
