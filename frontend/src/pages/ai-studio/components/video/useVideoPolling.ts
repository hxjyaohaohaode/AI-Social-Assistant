import { useEffect, useRef, useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { App } from 'antd';
import { getAiTaskStatus, continueLongVideo } from '@/services/ai';
import type { VideoGenerationResult, AiTask, VideoGenerationParams } from '@/types/ai';

/** 从 antd App 上下文推断 message 实例类型，避免耦合内部路径 */
type MessageInstance = ReturnType<typeof App.useApp>['message'];

interface LongVideoProgress { current: number; total: number }
type CompletedVideo = { task: AiTask; result: VideoGenerationResult };

interface UseVideoPollingParams {
  activeTask: AiTask | null;
  longVideoProgress: LongVideoProgress | null;
  isLongVideo: boolean;
  mode: 'std' | 'pro';
  aspectRatio: string;
  negativePrompt: string;
  setCompletedVideos: Dispatch<SetStateAction<CompletedVideo[]>>;
  setActiveTask: Dispatch<SetStateAction<AiTask | null>>;
  setLongVideoProgress: Dispatch<SetStateAction<LongVideoProgress | null>>;
  message: MessageInstance;
  /** 长视频分段状态同步回调（可选）。每段完成时调用，用于驱动 LongVideoSegmentCard 更新 */
  onSegmentCompleted?: (segmentIndex: number, task: AiTask, result: VideoGenerationResult) => void;
  /** 长视频续写时透传的额外 dto 片段（如 fps/resolution/subtitleStyle/bgmAssetId 等新参数） */
  continueDtoExtra?: Partial<VideoGenerationParams>;
}

/**
 * 视频任务轮询 Hook（从 video.tsx 提取）。
 *
 * 职责：
 * - 镜像关键状态到 ref（避免轮询闭包捕获陈旧值）
 * - 长视频分段续写（handleContinueLongVideo）
 * - 自适应间隔轮询任务状态（<30s→3s, <120s→10s, else→30s）
 * - 组件卸载时清理定时器
 * - 通过 onSegmentCompleted 回调同步分段状态到 useLongVideoSegments
 *
 * 设计规范合规：提取 59 行轮询逻辑，主文件 ≤300 行。
 */
export function useVideoPolling({
  activeTask, longVideoProgress, isLongVideo, mode, aspectRatio, negativePrompt,
  setCompletedVideos, setActiveTask, setLongVideoProgress, message,
  onSegmentCompleted,
  continueDtoExtra,
}: UseVideoPollingParams) {
  const pollTimerRef = useRef<ReturnType<typeof setTimeout>>();
  // 轮询闭包需要读取的最新值（避免闭包陈旧）
  const longVideoProgressRef = useRef(longVideoProgress);
  const isLongVideoRef = useRef(isLongVideo);
  const modeRef = useRef(mode);
  const aspectRatioRef = useRef(aspectRatio);
  const negativePromptRef = useRef(negativePrompt);
  const onSegmentCompletedRef = useRef(onSegmentCompleted);
  const continueDtoExtraRef = useRef(continueDtoExtra);

  useEffect(() => { longVideoProgressRef.current = longVideoProgress; }, [longVideoProgress]);
  useEffect(() => { isLongVideoRef.current = isLongVideo; }, [isLongVideo]);
  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { aspectRatioRef.current = aspectRatio; }, [aspectRatio]);
  useEffect(() => { negativePromptRef.current = negativePrompt; }, [negativePrompt]);
  useEffect(() => { onSegmentCompletedRef.current = onSegmentCompleted; }, [onSegmentCompleted]);
  useEffect(() => { continueDtoExtraRef.current = continueDtoExtra; }, [continueDtoExtra]);

  /** 长视频分段续写：基于尾帧触发下一段生成 */
  const handleContinueLongVideo = useCallback(async (taskId: string, tailFrameUrl: string) => {
    const progress = longVideoProgressRef.current;
    if (!progress) return;
    const nextIndex = progress.current + 1;
    setLongVideoProgress({ current: nextIndex, total: progress.total });
    try {
      await continueLongVideo(taskId, {
        segmentIndex: nextIndex,
        totalSegments: progress.total,
        tailFrameUrl,
        dto: {
          mode: modeRef.current,
          aspectRatio: aspectRatioRef.current,
          negativePrompt: negativePromptRef.current || undefined,
          ...continueDtoExtraRef.current,
        },
      });
      message.info(`长视频第${nextIndex + 1}/${progress.total}段已提交`);
    } catch (err) {
      console.error(`[VideoPolling] 长视频第${nextIndex + 1}段提交失败:`, err);
      message.error(`长视频第${nextIndex + 1}段提交失败`);
      setLongVideoProgress(null);
    }
  }, [message, setLongVideoProgress]);

  // 任务状态轮询：自适应间隔，任务完成/失败时自动停止
  useEffect(() => {
    const enabled = !!activeTask && activeTask.status !== 'completed' && activeTask.status !== 'failed';
    if (!enabled) return;

    let cancelled = false;
    const taskId = activeTask.id;

    const computeInterval = () => {
      if (!activeTask?.createdAt) return 3000;
      const elapsed = Date.now() - new Date(activeTask.createdAt).getTime();
      if (elapsed < 30000) return 3000;
      if (elapsed < 120000) return 10000;
      return 30000;
    };

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await getAiTaskStatus(taskId);
        if (cancelled) return;
        const resultData = res.data || res;
        const status = (resultData as Record<string, unknown>).status as string;
        const output = (resultData as Record<string, unknown>).output as Record<string, unknown> | undefined;

        if (status === 'completed' && output) {
          const videoResult = output as unknown as VideoGenerationResult;
          setCompletedVideos((prev) => [{ task: activeTask, result: videoResult }, ...prev]);
          setActiveTask(null);

          // 同步分段状态到 useLongVideoSegments（仅长视频场景）
          const progress = longVideoProgressRef.current;
          if (progress && onSegmentCompletedRef.current) {
            const completedSegmentIndex = progress.current;
            onSegmentCompletedRef.current(completedSegmentIndex, activeTask, videoResult);
          }

          if (progress && progress.current < progress.total && videoResult.tailFrameUrl) {
            handleContinueLongVideo(taskId, videoResult.tailFrameUrl);
          } else {
            setLongVideoProgress(null);
            message.success(isLongVideoRef.current ? '长视频全部段落生成完成！' : '视频生成成功！');
          }
          return;
        }
        if (status === 'failed') {
          message.error('视频生成失败');
          setActiveTask(null);
          setLongVideoProgress(null);
          return;
        }
      } catch {
        // 轮询错误静默忽略，下个周期重试
      }
      if (!cancelled) {
        pollTimerRef.current = setTimeout(poll, computeInterval());
      }
    };

    pollTimerRef.current = setTimeout(poll, computeInterval());

    return () => {
      cancelled = true;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, [activeTask, handleContinueLongVideo, message, setCompletedVideos, setActiveTask, setLongVideoProgress]);

  // 组件卸载时清理轮询定时器
  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);
}
