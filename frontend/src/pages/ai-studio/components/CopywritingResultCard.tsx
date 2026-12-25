import React, { useState } from 'react';
import { App, Card, Typography, Space, Button, Tag, Input } from 'antd';
import {
  CopyOutlined,
  EditOutlined,
  SaveOutlined,
  ReloadOutlined,
  SendOutlined,
  CheckOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import type { CopywritingResult } from '@/types/ai';
import { createTextAsset } from '@/services/assets';
 
const { Text, Paragraph } = Typography;
const { TextArea } = Input;

interface CopywritingResultCardProps {
  result: CopywritingResult;
  /** 重新生成回调，由父组件传入；不传则隐藏"重新生成"按钮 */
  onRegenerate?: () => void;
}

/**
 * 文案结果卡片
 *
 * 交互能力：
 * - 复制：将当前内容（含编辑后）写入剪贴板，并给出 message.success 反馈
 * - 编辑：切换为 TextArea 编辑模式，再次点击"完成"退出编辑
 * - 存入素材库：调用 POST /api/assets 创建文本素材（后端待补充该端点）
 * - 去发布：跳转到 /matrix/publish，并通过 location.state 传递文案内容
 * - 重新生成：调用父组件传入的 onRegenerate 回调
 */
const CopywritingResultCard: React.FC<CopywritingResultCardProps> = ({ result, onRegenerate }) => {
  const { message } = App.useApp();
  const navigate = useNavigate();

  const [editing, setEditing] = useState(false);
  const [editedContent, setEditedContent] = useState(result.content);
  const [saving, setSaving] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(editedContent).then(
      () => message.success('已复制到剪贴板'),
      () => message.error('复制失败，请稍后重试'),
    );
  };

  const handleToggleEdit = () => {
    setEditing((prev) => !prev);
  };

  const handleSaveToAssets = async () => {
    setSaving(true);
    try {
      await createTextAsset({
        fileName: result.title ? `${result.title}.txt` : 'copywriting.txt',
        content: editedContent,
        tags: [result.platform, result.style],
        category: 'copywriting',
        source: 'ai-studio',
      });
      message.success('已存入素材库');
    } catch (err) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`存入素材库失败：${backendMessage || axiosErr.message || '未知错误'}`);
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = () => {
    navigate('/matrix/publish', {
      state: {
        copywritingResult: {
          title: result.title,
          content: editedContent,
          platform: result.platform,
          style: result.style,
          wordCount: editedContent.length,
        },
      },
    });
  };

  return (
    <Card size="small">
      <div style={{ marginBottom: 8 }}>
        <Space>
          <Tag color="blue">{result.platform}</Tag>
          <Tag>{result.style}</Tag>
          <Text type="secondary">{editedContent.length}字</Text>
        </Space>
      </div>
      <Text strong style={{ display: 'block', marginBottom: 8 }}>{result.title}</Text>
      {editing ? (
        <TextArea
          value={editedContent}
          onChange={(e) => setEditedContent(e.target.value)}
          autoSize={{ minRows: 4, maxRows: 12 }}
          style={{ marginBottom: 8 }}
        />
      ) : (
        <Paragraph style={{ whiteSpace: 'pre-wrap', lineHeight: 1.8 }}>{editedContent}</Paragraph>
      )}
      <Space wrap>
        <Button size="small" icon={React.createElement(CopyOutlined)} onClick={handleCopy}>
          复制
        </Button>
        <Button
          size="small"
          icon={React.createElement(editing ? CheckOutlined : EditOutlined)}
          onClick={handleToggleEdit}
        >
          {editing ? '完成' : '编辑'}
        </Button>
        <Button
          size="small"
          icon={React.createElement(SaveOutlined)}
          onClick={handleSaveToAssets}
          loading={saving}
        >
          存入素材库
        </Button>
        <Button
          size="small"
          icon={React.createElement(SendOutlined)}
          onClick={handlePublish}
        >
          去发布
        </Button>
        {onRegenerate && (
          <Button
            size="small"
            icon={React.createElement(ReloadOutlined)}
            onClick={onRegenerate}
          >
            重新生成
          </Button>
        )}
      </Space>
    </Card>
  );
};

export default CopywritingResultCard;
