import React, { useState, useEffect, useRef, useCallback } from 'react';
import { App, Card, Button, Space, Typography, Tag, Modal, Tooltip } from 'antd';
import { PlayCircleOutlined, DownloadOutlined, SaveOutlined, SendOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import type { VideoGenerationResult, AiTask } from '@/types/ai';
import { uploadAsset } from '@/services/assets';
import { createContent } from '@/services/content';
import { fetchWithTimeout } from '@/utils/fetch-with-timeout';

const { Text, Paragraph } = Typography;

interface VideoResultCardProps {
  result: VideoGenerationResult;
  task: AiTask;
  /** 是否在生成完成后自动入库到素材库（开关由父组件控制，持久化在 localStorage） */
  autoSave?: boolean;
}

/**
 * 视频生成结果卡片
 *
 * 交互能力（与 CopywritingResultCard / ImageResultGrid 对齐）：
 * - 预览：点击封面播放按钮打开 Modal 播放视频
 * - 下载：fetch 视频 URL 为 blob，通过 a.download 触发下载；CORS 失败时回退到新窗口打开
 * - 存入素材库：fetch 视频 URL 为 blob，调用 POST /assets/upload（multipart）创建资产记录，
 *   入库时自动填充生成参数（prompt/provider/duration/resolution/source/sourceTaskId）并启用 autoTag
 * - 发布：先调用 createContent 将视频信息保存为内容草稿，再跳转 /matrix/publish 并传 preselectedContentId
 *
 * 自动入库：当 autoSave=true 时，组件 mount 后自动调用 handleSaveToAssets，
 * 通过 autoSavedRef 去重避免重复入库。
 */
const VideoResultCard: React.FC<VideoResultCardProps> = ({ result, task, autoSave = false }) => {
  const { message } = App.useApp();
  const navigate = useNavigate();

  const [previewVisible, setPreviewVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);

  // 自动入库去重：确保每个视频只自动入库一次
  const autoSavedRef = useRef(false);

  /** 从 task.inputParams 提取 prompt 文本（用于元数据回填与 autoTag 匹配） */
  const promptText = task.inputParams && typeof task.inputParams === 'object' && 'prompt' in task.inputParams
    ? String(task.inputParams.prompt)
    : '';

  /** fetch 视频 URL 为 Blob（用于下载与上传）；2026-08-22：改用带超时封装，避免网络异常时永久挂起 */
  const fetchVideoBlob = async (url: string): Promise<Blob> => {
    // 视频文件较大，放宽至 60s
    const res = await fetchWithTimeout(url, { credentials: 'include' }, 60000);
    if (!res.ok) throw new Error(`视频获取失败：${res.status}`);
    return res.blob();
  };

  /** 触发浏览器下载 */
  const handleDownload = async () => {
    try {
      const blob = await fetchVideoBlob(result.videoUrl);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `ai-video-${result.provider}-${Date.now()}.mp4`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(objectUrl);
      message.success('视频下载已开始');
    } catch (err) {
      // CORS 或其他失败：回退到新窗口打开
      window.open(result.videoUrl, '_blank', 'noopener,noreferrer');
      const errMsg = err instanceof Error ? err.message : '未知错误';
      message.warning(`直接下载失败（${errMsg}），已在新窗口打开，请右键保存`);
    }
  };

  /**
   * 存入素材库：fetch 为 blob 后调用 multipart 上传接口
   *
   * 元数据填充（SubTask 5.2）：prompt / provider / duration / source / sourceTaskId 全部写入资产记录，
   * 便于后续在素材库中按生成参数检索、按任务追溯。
   * 自动打标签（SubTask 5.3）：autoTag=true 让后端基于 prompt 关键词字典匹配内容分类标签。
   *
   * @param isAuto 是否为自动入库触发（控制成功提示文案与 toast 时长）
   */
  const handleSaveToAssets = useCallback(
    async (isAuto = false) => {
      setSaving(true);
      try {
        const blob = await fetchVideoBlob(result.videoUrl);
        const formData = new FormData();
        const fileName = `ai-video-${result.provider}-${Date.now()}.mp4`;
        formData.append('file', blob, fileName);
        await uploadAsset(formData, {
          tags: ['ai-generated', result.provider],
          category: 'ai-video',
          source: 'ai-studio/video',
          sourceTaskId: task.id,
          duration: result.duration,
          autoTag: true,
          prompt: promptText,
        });
        if (isAuto) {
          message.success({ content: '已自动入库到素材库', duration: 2 });
        } else {
          message.success('已存入素材库');
        }
      } catch (err) {
        const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
        const backendMessage = axiosErr.response?.data?.message;
        message.error(`存入素材库失败：${backendMessage || axiosErr.message || '未知错误'}`);
      } finally {
        setSaving(false);
      }
    },
    [result, task, promptText, message],
  );

  /**
   * 自动入库 effect：当 autoSave 开启时，组件 mount 后自动调用入库。
   * 通过 autoSavedRef 去重，确保只触发一次。
   */
  useEffect(() => {
    if (!autoSave || autoSavedRef.current) return;
    autoSavedRef.current = true;
    handleSaveToAssets(true);
  }, [autoSave, handleSaveToAssets]);

  /** 发布：先创建内容草稿，再跳转发布页选账号（与 video-studio.tsx 的 handlePublish 链路一致） */
  const handlePublish = async () => {
    setPublishing(true);
    try {
      const promptText = task.inputParams && typeof task.inputParams === 'object' && 'prompt' in task.inputParams
        ? String(task.inputParams.prompt)
        : '';
      const contentResult = await createContent({
        title: promptText ? `AI 生成视频：${promptText.slice(0, 30)}` : 'AI 生成视频',
        body: promptText,
        contentType: 'video',
        metadata: {
          videoUrl: result.videoUrl,
          coverUrl: result.coverUrl,
          duration: result.duration,
          resolution: result.resolution,
          provider: result.provider,
          cost: result.cost,
          source: 'ai-studio/video',
          taskId: task.id,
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

  return (
    <>
      <Card>
        <div style={{ display: 'flex', gap: 16 }}>
          <div style={{ flex: '0 0 240px' }}>
            <div style={{ position: 'relative', borderRadius: 8, overflow: 'hidden', background: '#1A1A1E' }}>
              <img
                src={result.coverUrl}
                alt="Video cover"
                loading="lazy"
                decoding="async"
                style={{ width: '100%', height: 160, objectFit: 'cover' }}
              />
              <Button
                type="primary"
                shape="circle"
                icon={React.createElement(PlayCircleOutlined)}
                size="large"
                aria-label="预览视频"
                onClick={() => setPreviewVisible(true)}
                style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}
              />
            </div>
          </div>
          <div style={{ flex: 1 }}>
            <Paragraph ellipsis={{ rows: 2 }}>{task.inputParams && typeof task.inputParams === 'object' && 'prompt' in task.inputParams ? String(task.inputParams.prompt) : JSON.stringify(task.inputParams)}</Paragraph>
            <Space size={8} style={{ marginBottom: 8 }}>
              <Tag>{result.resolution}</Tag>
              <Tag color="blue">{result.duration}秒</Tag>
              <Tag color="green">{result.provider}</Tag>
            </Space>
            <div style={{ marginBottom: 8 }}>
              <Text type="secondary">费用：¥{result.cost.toFixed(2)}</Text>
            </div>
            <Space>
              <Tooltip title="下载到本地">
                <Button
                  icon={React.createElement(DownloadOutlined)}
                  size="small"
                  aria-label="下载视频"
                  onClick={handleDownload}
                >
                  下载
                </Button>
              </Tooltip>
              <Tooltip title="存入素材库">
                <Button
                  icon={React.createElement(SaveOutlined)}
                  size="small"
                  aria-label="存入素材库"
                  loading={saving}
                  onClick={() => handleSaveToAssets()}
                >
                  存入素材库
                </Button>
              </Tooltip>
              <Tooltip title="跳转到发布">
                <Button
                  type="primary"
                  icon={React.createElement(SendOutlined)}
                  size="small"
                  aria-label="去发布"
                  loading={publishing}
                  onClick={handlePublish}
                >
                  发布
                </Button>
              </Tooltip>
            </Space>
          </div>
        </div>
      </Card>

      <Modal
        open={previewVisible}
        footer={null}
        onCancel={() => setPreviewVisible(false)}
        width={720}
        destroyOnHidden
        title="视频预览"
      >
        <video src={result.videoUrl} controls autoPlay style={{ width: '100%', maxHeight: '70vh' }} />
      </Modal>
    </>
  );
};

export default VideoResultCard;
