/**
 * 视频生成主页面 — 状态与逻辑聚合 Hook。
 *
 * 聚合内容：
 *   - 表单状态（prompt / negativePrompt / generationMode / duration / mode / ratio / sound / switches）
 *   - 上传与参考素材状态（imageUrl / imageTailUrl / videoUrl / videoReferType）
 *   - 高级参数（resolution / fps / subtitleStyle / bgmAssetId / transition / intro / outro）
 *   - 任务状态（loading / activeTask / completedVideos / longVideoProgress）
 *   - 子 Hook 组合（useTrackedBlobUrls / useLongVideoSegments / useVideoPolling / useCollectionReferencePrompt）
 *   - 事件处理（handleGenerate / handleCollectionSelect / handleAutoSaveChange / regenerateSegment）
 *
 * 设计规范合规：主文件 ≤300 行；不使用 any / @ts-ignore。
 */
import { useState, useMemo } from 'react';
import { App } from 'antd';
import type { CollectedContent } from '@/services/collection';
import { generateVideo } from '@/services/ai';
import type {
  AiTask, VideoGenerationParams, VideoGenerationResult,
} from '@/types/ai';
import {
  buildCollectionPromptText,
  useCollectionReferencePrompt,
} from '../CollectionReferenceDrawer';
import type { VideoAdvancedSettingsValue } from '../VideoAdvancedSettings';
import { useTrackedBlobUrls } from './useTrackedBlobUrls';
import { useLongVideoSegments } from './useLongVideoSegments';
import { useVideoPolling } from './useVideoPolling';

/** 长视频分段时长上限（秒） */
const LONG_VIDEO_SEGMENT_MAX_DURATION = 10;
/** 短视频时长阈值（秒），<= 此值视为短视频单次生成 */
const SHORT_VIDEO_MAX_DURATION = 15;

type CompletedVideo = { task: AiTask; result: VideoGenerationResult };
type LongVideoProgress = { current: number; total: number };

/** 高级参数初始值（含字幕样式默认） */
const initialAdvancedSettings: VideoAdvancedSettingsValue = {
  resolution: '1080p',
  fps: 30,
  subtitleStyle: {
    fontFamily: 'Noto Sans CJK SC',
    fontSize: 36,
    color: '#FAF9F7',
    position: 'bottom',
    strokeColor: '#1A1A1E',
    strokeWidth: 1,
    backgroundColor: 'rgba(26, 26, 30, 0.5)',
  },
};

/**
 * 视频生成工作室状态 Hook。
 *
 * 返回 UI 渲染所需的全部状态与回调；调用方无需关心轮询、分段续写与采集预填细节。
 */
export function useVideoStudio() {
  const { message } = App.useApp();

  // ---- 表单状态 ----
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [generationMode, setGenerationMode] = useState<'text2video' | 'image2video' | 'video2video'>('text2video');
  const [duration, setDuration] = useState(5);
  const [mode, setMode] = useState<'std' | 'pro'>('std');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [sound, setSound] = useState(true);
  const [optimizePrompt, setOptimizePrompt] = useState(true);
  const [imageUrl, setImageUrl] = useState('');
  const [imageTailUrl, setImageTailUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoReferType, setVideoReferType] = useState<'feature' | 'base'>('feature');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [advancedSettings, setAdvancedSettings] = useState<VideoAdvancedSettingsValue>(initialAdvancedSettings);

  // ---- 自动入库开关：同步 localStorage ----
  const [autoSaveToAssets, setAutoSaveToAssets] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ai-studio-auto-save') === 'true';
    } catch {
      return false;
    }
  });

  const handleAutoSaveChange = (checked: boolean) => {
    setAutoSaveToAssets(checked);
    try {
      localStorage.setItem('ai-studio-auto-save', String(checked));
    } catch {
      // localStorage 不可用时静默忽略
    }
  };

  // ---- 任务状态 ----
  const [loading, setLoading] = useState(false);
  const [activeTask, setActiveTask] = useState<AiTask | null>(null);
  const [completedVideos, setCompletedVideos] = useState<CompletedVideo[]>([]);
  const [longVideoProgress, setLongVideoProgress] = useState<LongVideoProgress | null>(null);
  const [collectionDrawerOpen, setCollectionDrawerOpen] = useState(false);

  // ---- 子 Hook：Blob URL 管理 / 采集参考预填 ----
  const { createTrackedBlobUrl, revokeTrackedBlobUrl } = useTrackedBlobUrls();
  useCollectionReferencePrompt(setPrompt);

  // ---- 派生状态：长视频判定与分段计算 ----
  const isLongVideo = duration > SHORT_VIDEO_MAX_DURATION;
  const totalSegments = isLongVideo ? Math.ceil(duration / LONG_VIDEO_SEGMENT_MAX_DURATION) : 1;
  const segmentDuration = isLongVideo ? LONG_VIDEO_SEGMENT_MAX_DURATION : duration;

  // ---- 续写时透传给后端的额外参数（高级设置 + 开关） ----
  const continueDtoExtra = useMemo<Partial<VideoGenerationParams>>(() => ({
    fps: advancedSettings.fps,
    resolution: advancedSettings.resolution,
    subtitleStyle: advancedSettings.subtitleStyle,
    bgmAssetId: advancedSettings.bgmAssetId,
    transition: advancedSettings.transition,
    introAssetId: advancedSettings.introAssetId,
    outroAssetId: advancedSettings.outroAssetId,
    optimizePrompt,
    sound,
  }), [advancedSettings, optimizePrompt, sound]);

  // ---- 长视频分段管理 Hook ----
  const continueDto = useMemo<Partial<VideoGenerationParams>>(() => ({
    mode,
    aspectRatio,
    negativePrompt: negativePrompt || undefined,
    imageUrl: imageUrl || undefined,
    ...continueDtoExtra,
  }), [mode, aspectRatio, negativePrompt, imageUrl, continueDtoExtra]);

  const {
    segments,
    regeneratingSegmentIndex,
    markSegmentCompleted,
    regenerateSegment,
  } = useLongVideoSegments({
    parentTaskId: activeTask?.id ?? null,
    totalSegments,
    segmentDuration,
    continueDto,
    setCompletedVideos,
    message,
  });

  // ---- 任务状态轮询（自适应间隔 + 长视频分段续写） ----
  useVideoPolling({
    activeTask,
    longVideoProgress,
    isLongVideo,
    mode,
    aspectRatio,
    negativePrompt,
    setCompletedVideos,
    setActiveTask,
    setLongVideoProgress,
    message,
    onSegmentCompleted: markSegmentCompleted,
    continueDtoExtra,
  });

  // ---- 采集参考选择：追加到 prompt ----
  const handleCollectionSelect = (content: CollectedContent) => {
    const promptText = buildCollectionPromptText(content);
    if (promptText) {
      setPrompt((prev) => (prev ? `${prev}\n${promptText}` : promptText));
    }
  };

  // ---- 事件处理：提交视频生成 ----
  const handleGenerate = async () => {
    if (!prompt.trim()) {
      message.warning('请输入视频描述提示词');
      return;
    }
    if (generationMode === 'image2video' && !imageUrl) {
      message.warning('请上传首帧图片');
      return;
    }
    if (generationMode === 'video2video' && !videoUrl) {
      message.warning('请上传参考视频');
      return;
    }
    if (activeTask) {
      message.warning('当前任务进行中，请等待完成');
      return;
    }

    setLoading(true);
    try {
      const params: VideoGenerationParams = {
        prompt,
        negativePrompt: negativePrompt || undefined,
        duration,
        mode,
        aspectRatio,
        sound,
        generationMode,
        imageUrl: imageUrl || undefined,
        imageTailUrl: imageTailUrl || undefined,
        videoUrl: videoUrl || undefined,
        videoReferType,
        optimizePrompt,
        fps: advancedSettings.fps,
        resolution: advancedSettings.resolution,
        subtitleStyle: advancedSettings.subtitleStyle,
        bgmAssetId: advancedSettings.bgmAssetId,
        transition: advancedSettings.transition,
        introAssetId: advancedSettings.introAssetId,
        outroAssetId: advancedSettings.outroAssetId,
      };
      const result = await generateVideo(params);
      const task = result.data as unknown as AiTask;
      setActiveTask(task);
      if (isLongVideo) {
        setLongVideoProgress({ current: 0, total: totalSegments });
      }
      message.success(
        isLongVideo
          ? `长视频任务已提交，将分 ${totalSegments} 段生成`
          : '视频生成任务已提交',
      );
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '提交失败，请重试';
      message.error(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  return {
    // 表单状态
    prompt, setPrompt,
    negativePrompt, setNegativePrompt,
    generationMode, setGenerationMode,
    duration, setDuration,
    mode, setMode,
    aspectRatio, setAspectRatio,
    sound, setSound,
    optimizePrompt, setOptimizePrompt,
    autoSaveToAssets, handleAutoSaveChange,
    imageUrl, setImageUrl,
    imageTailUrl, setImageTailUrl,
    videoUrl, setVideoUrl,
    videoReferType, setVideoReferType,
    showAdvanced, setShowAdvanced,
    advancedSettings, setAdvancedSettings,
    isLongVideo, totalSegments,
    // 任务状态
    loading, activeTask, completedVideos,
    longVideoProgress,
    collectionDrawerOpen, setCollectionDrawerOpen,
    // Blob URL 管理
    createTrackedBlobUrl, revokeTrackedBlobUrl,
    // 长视频分段
    segments, regeneratingSegmentIndex, regenerateSegment,
    // 事件
    handleGenerate, handleCollectionSelect,
  };
}
