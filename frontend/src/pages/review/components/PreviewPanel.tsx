import React, { useEffect, useRef, useState } from 'react';
import { Empty, Spin, Typography } from 'antd';
import Icon from '@/components/Icon';
import type { ReviewTask } from '@/types/closed-loop';

const { Text } = Typography;

interface PreviewPanelProps {
  /** 当前审核任务 */
  task: ReviewTask | null;
  /** 是否放大预览（Space 触发） */
  zoomed: boolean;
  /** 切换放大状态 */
  onToggleZoom: () => void;
}

/**
 * 审核中心 — 大图预览面板
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 占据左侧 60% 宽度，提供沉浸式内容预览
 *   2. 视频自动播放一遍（muted + endsAfter one play），不打扰用户
 *   3. 大图无边框，仅靠柔和阴影区分层次（规范 7.1 无边框设计）
 *   4. 亚克力质感背景（极低不透明度 + 噪点）作为图片加载前的占位
 *   5. 支持空状态情感化引导（规范 9.2 情感化设计）
 *
 * 信息来源：任务描述"左侧60%大图预览区，支持图片/视频，视频自动播放一遍"
 */
const PreviewPanel: React.FC<PreviewPanelProps> = ({ task, zoomed, onToggleZoom }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [mediaLoading, setMediaLoading] = useState(true);

  /**
   * 从 ReviewTask.metadata 中提取媒体 URL
   * 后端 ReviewTask 暂未直接携带 mediaUrl，这里假设通过 contentId 派生
   * [待后端实测验证] 后端可能扩展 ReviewTask 字段或返回 metadata
   */
  const mediaInfo = (() => {
    if (!task) return null;
    // 兼容字段：优先使用 task 上可能扩展的 mediaUrl/mediaType，回退到 metadata
    const t = task as ReviewTask & {
      mediaUrl?: string;
      mediaType?: 'image' | 'video';
      metadata?: Record<string, unknown>;
    };
    const url = t.mediaUrl || (t.metadata?.mediaUrl as string | undefined);
    const type = t.mediaType || (t.metadata?.mediaType as 'image' | 'video' | undefined);
    return { url, type };
  })();

  /** 切换任务时重置加载态并重播视频 */
  useEffect(() => {
    setMediaLoading(true);
    if (videoRef.current && mediaInfo?.type === 'video') {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(() => {
        // 自动播放被浏览器拦截时静默处理，用户可手动点击播放
      });
    }
  }, [task?.id, mediaInfo?.type]);

  if (!task) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'rgba(245, 243, 239, 0.5)',
          backdropFilter: 'blur(8px)',
          borderRadius: 14,
        }}
      >
        <Empty description="暂无待审核内容" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'relative',
        height: '100%',
        background: 'linear-gradient(135deg, #F7F6F2 0%, #EFEFEC 100%)',
        borderRadius: 14,
        overflow: 'hidden',
        boxShadow: '0 4px 12px rgba(26, 26, 30, 0.06), 0 1px 3px rgba(26, 26, 30, 0.04)',
        transition: 'transform 0.35s var(--spring-heavy)',
        transform: zoomed ? 'scale(1.02)' : 'scale(1)',
        cursor: 'zoom-in',
      }}
      onClick={onToggleZoom}
    >
      {/* 加载态 */}
      {mediaLoading && mediaInfo?.url && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1,
            pointerEvents: 'none',
          }}
        >
          <Spin size="large" />
        </div>
      )}

      {/* 媒体展示 */}
      {mediaInfo?.url ? (
        mediaInfo.type === 'video' ? (
          <video
            ref={videoRef}
            src={mediaInfo.url}
            poster={undefined}
            muted
            controls
            playsInline
            onLoadStart={() => setMediaLoading(false)}
            onLoadedData={() => setMediaLoading(false)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              background: '#1A1A1E',
            }}
          />
        ) : (
          <img
            src={mediaInfo.url}
            alt={task.contentTitle || '待审核内容'}
            onLoad={() => setMediaLoading(false)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
            }}
          />
        )
      ) : (
        // 无媒体 URL 时显示内容标题占位
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 32,
            textAlign: 'center',
          }}
        >
          <Icon name="Image" size={48} color="#B5B4B0" />
          <Text type="secondary" style={{ marginTop: 12, fontSize: 13 }}>
            {task.contentTitle || `内容 ${task.contentId.slice(0, 8)}`}
          </Text>
          <Text type="secondary" style={{ marginTop: 4, fontSize: 11, opacity: 0.6 }}>
            该内容未携带媒体文件，请在信息面板查看正文
          </Text>
        </div>
      )}

      {/* 右下角放大提示 */}
      <div
        style={{
          position: 'absolute',
          bottom: 12,
          right: 12,
          padding: '4px 10px',
          background: 'rgba(26, 26, 30, 0.55)',
          backdropFilter: 'blur(8px)',
          borderRadius: 12,
          color: '#FAF9F7',
          fontSize: 11,
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          pointerEvents: 'none',
        }}
      >
        <Icon name="Maximize" size={12} color="#FAF9F7" />
        <span>Space {zoomed ? '缩小' : '放大'}</span>
      </div>
    </div>
  );
};

export default PreviewPanel;
