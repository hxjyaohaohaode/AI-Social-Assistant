import React, { useState, useEffect, useRef, useCallback } from 'react';
import { App, Row, Col, Card, Button, Image, Typography, Tooltip } from 'antd';
import { DownloadOutlined, SaveOutlined, SendOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import type { ImageGenerationResult, AiTask } from '@/types/ai';
import { uploadAsset } from '@/services/assets';
import { createContent } from '@/services/content';
import { fetchWithTimeout } from '@/utils/fetch-with-timeout';

const { Text } = Typography;

interface ImageResultGridProps {
  results: ImageGenerationResult[];
  /** 是否在生成完成后自动入库到素材库（开关由父组件控制，持久化在 localStorage） */
  autoSave?: boolean;
  /** 生成时的提示词，作为元数据写入资产记录，并用于后端 autoTag 匹配 */
  prompt?: string;
  /** 关联的 AI 任务，用于回填 sourceTaskId 等追溯字段 */
  task?: AiTask;
}

/**
 * 图片生成结果展示卡片组
 *
 * 交互能力（与 CopywritingResultCard 对齐，避免"演示玩具"级占位）：
 * - 下载：fetch 图片为 blob，通过 a.download 触发浏览器下载；CORS 失败时回退到新窗口打开
 * - 存入素材库：fetch 图片为 blob，调用 POST /assets/upload（multipart）创建资产记录，
 *   入库时自动填充生成参数（prompt/provider/seed/尺寸/source/sourceTaskId）并启用 autoTag
 * - 发布：先调用 createContent 将图片信息保存为内容草稿，再跳转 /matrix/publish 并传 preselectedContentId
 *
 * 自动入库：当 autoSave=true 时，新图片首次进入组件即自动调用 handleSaveToAssets，
 * 通过 autoSavedRef 去重避免重复入库。
 */
const ImageResultGrid: React.FC<ImageResultGridProps> = ({ results, autoSave = false, prompt = '', task }) => {
  const { message } = App.useApp();
  const navigate = useNavigate();

  // 每张图片独立的保存/发布状态，避免一组图片共享一个 loading 造成"卡顿"假象
  const [savingKeys, setSavingKeys] = useState<Set<string>>(new Set());
  const [publishingKeys, setPublishingKeys] = useState<Set<string>>(new Set());

  // 自动入库去重：记录已自动入库的图片 URL，避免 results 引用变化导致重复入库
  const autoSavedRef = useRef<Set<string>>(new Set());

  /** fetch 图片 URL 为 Blob（用于下载与上传）；2026-08-22：改用带超时封装，避免网络异常时永久挂起 */
  const fetchImageBlob = async (url: string): Promise<Blob> => {
    const res = await fetchWithTimeout(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`图片获取失败：${res.status}`);
    return res.blob();
  };

  /**
   * 存入素材库：fetch 为 blob 后调用 multipart 上传接口
   *
   * 元数据填充（SubTask 5.2）：prompt / provider / 尺寸 / source / sourceTaskId 全部写入资产记录，
   * 便于后续在素材库中按生成参数检索、按任务追溯。
   * 自动打标签（SubTask 5.3）：autoTag=true 让后端基于 prompt 关键词字典匹配内容分类标签。
   *
   * @param isAuto 是否为自动入库触发（控制成功提示文案与 toast 时长）
   */
  const handleSaveToAssets = useCallback(
    async (
      imageUrl: string,
      seed: number,
      provider: string,
      width: number,
      height: number,
      isAuto = false,
    ) => {
      const key = `${seed}-${imageUrl}`;
      setSavingKeys((prev) => new Set(prev).add(key));
      try {
        const blob = await fetchImageBlob(imageUrl);
        const formData = new FormData();
        const fileName = `ai-image-${seed}-${Date.now()}.png`;
        formData.append('file', blob, fileName);
        await uploadAsset(formData, {
          tags: ['ai-generated', provider],
          category: 'ai-image',
          source: 'ai-studio/image',
          sourceTaskId: task?.id,
          width,
          height,
          autoTag: true,
          prompt,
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
        setSavingKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [prompt, task, message],
  );

  /**
   * 自动入库 effect：当 autoSave 开启时，对新出现的图片自动调用入库。
   * 通过 autoSavedRef 去重，确保每张图片只自动入库一次。
   * 注意：useEffect 必须在所有 early return 之前调用，否则违反 React Hooks 规则。
   */
  useEffect(() => {
    if (!autoSave || results.length === 0) return;
    results.forEach((group) => {
      (group.images ?? []).forEach((img) => {
        if (autoSavedRef.current.has(img.url)) return;
        autoSavedRef.current.add(img.url);
        handleSaveToAssets(img.url, img.seed, group.provider, img.width, img.height, true);
      });
    });
  }, [results, autoSave, handleSaveToAssets]);

  // early return 必须在所有 Hooks 调用之后（避免违反 React Hooks 规则）
  if (results.length === 0) return null;

  /** 触发浏览器下载 */
  const handleDownload = async (imageUrl: string, seed: number) => {
    try {
      const blob = await fetchImageBlob(imageUrl);
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `ai-image-${seed}-${Date.now()}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      // 释放对象 URL，避免内存泄漏
      URL.revokeObjectURL(objectUrl);
      message.success('图片下载已开始');
    } catch (err) {
      // CORS 或其他失败：回退到新窗口打开，让用户手动保存
      window.open(imageUrl, '_blank', 'noopener,noreferrer');
      const errMsg = err instanceof Error ? err.message : '未知错误';
      message.warning(`直接下载失败（${errMsg}），已在新窗口打开，请右键保存`);
    }
  };

  /** 发布：先创建内容草稿，再跳转发布页选账号 */
  const handlePublish = async (imageUrl: string, seed: number, provider: string, width: number, height: number) => {
    const key = `${seed}-${imageUrl}`;
    setPublishingKeys((prev) => new Set(prev).add(key));
    try {
      const contentResult = await createContent({
        title: `AI 生成图片 #${seed}`,
        body: '',
        contentType: 'image',
        metadata: {
          imageUrl,
          seed,
          provider,
          width,
          height,
          source: 'ai-studio/image',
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
      setPublishingKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  return (
    <div>
      {results.map((result, groupIndex) => (
        <div key={groupIndex} style={{ marginBottom: 24 }}>
          <div style={{ marginBottom: 8 }}>
            <Text type="secondary">提供商：{result.provider} | 费用：¥{result.cost.toFixed(2)}</Text>
          </div>
          <Row gutter={[12, 12]}>
            {(result.images ?? []).map((img, index) => {
              const saveKey = `${img.seed}-${img.url}`;
              const isSaving = savingKeys.has(saveKey);
              const isPublishing = publishingKeys.has(saveKey);
              return (
                <Col xs={12} sm={8} md={6} key={index}>
                  <Card
                    size="small"
                    hoverable
                    cover={
                      <Image
                        src={img.url}
                        alt={`Generated ${index + 1}`}
                        style={{ width: '100%', height: 200, objectFit: 'cover' }}
                        preview
                      />
                    }
                    actions={[
                      <Tooltip title="下载到本地" key="download">
                        <Button
                          type="text"
                          icon={React.createElement(DownloadOutlined)}
                          size="small"
                          aria-label="下载图片"
                          onClick={() => handleDownload(img.url, img.seed)}
                        />
                      </Tooltip>,
                      <Tooltip title="存入素材库" key="save">
                        <Button
                          type="text"
                          icon={React.createElement(SaveOutlined)}
                          size="small"
                          aria-label="存入素材库"
                          loading={isSaving}
                          onClick={() => handleSaveToAssets(img.url, img.seed, result.provider, img.width, img.height)}
                        />
                      </Tooltip>,
                      <Tooltip title="跳转到发布" key="publish">
                        <Button
                          type="text"
                          icon={React.createElement(SendOutlined)}
                          size="small"
                          aria-label="去发布"
                          loading={isPublishing}
                          onClick={() => handlePublish(img.url, img.seed, result.provider, img.width, img.height)}
                        />
                      </Tooltip>,
                    ]}
                  >
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      {img.width}×{img.height} | seed: {img.seed}
                    </Text>
                  </Card>
                </Col>
              );
            })}
          </Row>
        </div>
      ))}
    </div>
  );
};

export default ImageResultGrid;
