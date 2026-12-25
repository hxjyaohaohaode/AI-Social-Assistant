import React, { useState } from 'react';
import { App, Modal, Form, Input, Select, Switch } from 'antd';
import { createCollectionTask, updateCollectionTask } from '@/services/collection';
import type { CollectionTask } from '@/services/collection';

interface TaskConfigFormProps {
  visible: boolean;
  editingTask: CollectionTask | null;
  onClose: () => void;
  onSuccess: () => void;
}

const platformOptions = [
  { value: 'douyin', label: '抖音' },
  { value: 'xiaohongshu', label: '小红书' },
  { value: 'wechat_channel', label: '视频号' },
];

const typeOptions = [
  { value: 'keyword', label: '关键词采集' },
  { value: 'account', label: '账号采集' },
  { value: 'topic', label: '话题采集' },
  { value: 'hot_search', label: '热搜采集' },
];

const TaskConfigForm: React.FC<TaskConfigFormProps> = ({ visible, editingTask, onClose, onSuccess }) => {
  const { message } = App.useApp();

  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);

  const handleOk = async () => {
    try {
      const values = await form.validateFields();
      setSubmitting(true);
      if (editingTask) {
        await updateCollectionTask(editingTask.id, values);
        message.success('更新成功');
      } else {
        await createCollectionTask(values);
        message.success('创建成功');
      }
      onSuccess();
    } catch {
      // validation error
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={editingTask ? '编辑采集任务' : '新建采集任务'}
      open={visible}
      onOk={handleOk}
      onCancel={onClose}
      confirmLoading={submitting}
      width={600}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={editingTask ? {
          name: editingTask.name,
          platform: editingTask.platform,
          taskType: editingTask.taskType,
          isEnabled: editingTask.isEnabled,
        } : { isEnabled: true }}
      >
        <Form.Item name="name" label="任务名称" rules={[{ required: true, message: '请输入任务名称' }]}>
          <Input placeholder="请输入任务名称" />
        </Form.Item>
        <Form.Item name="platform" label="采集平台" rules={[{ required: true }]}>
          <Select options={platformOptions} />
        </Form.Item>
        <Form.Item name="taskType" label="采集类型" rules={[{ required: true }]}>
          <Select options={typeOptions} />
        </Form.Item>
        <Form.Item name="scheduleCron" label="定时规则（Cron）">
          <Input placeholder="如：0 */2 * * *（每2小时执行一次）" />
        </Form.Item>
        <Form.Item name="isEnabled" label="启用" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default TaskConfigForm;
