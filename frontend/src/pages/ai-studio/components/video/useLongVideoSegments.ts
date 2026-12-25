import { useState, useRef, useCallback, useEffect } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { App } from 'antd';
import { getAiTaskStatus, continueLongVideo } from '@/services/ai';
import type { VideoGenerationResult, AiTask, VideoGenerationParams } from '@/types/ai';
import type { LongVideoSegment } from '../LongVideoSegmentCard';

/** 从 antd App 上下文推断 message 实例类型 */
type MessageInstance = ReturnType<typeof App.useApp>['message'];

interface UseLongVideoSegmentsParams {
  /** 父任务 ID（首次生成任务） */
  parentTaskId: string | null;
  /** 总段数 */
  totalSegments: number;
  /** 单段时长（秒） */
  segmentDuration: number;
  /** 续写时透传给后端的 dto 片段 */
  continueDto?: Partial<VideoGenerationParams>;
  /** 已完成视频列表（用于同步给主 completedVideos） */
  setCompletedVideos: Dispatch<SetStateAction<Array<{ task: AiTask; result: VideoGenerationResult }>>>;
  message: MessageInstance;
}

/**
 * 长视频分段管理 Hook（Task 13 SubTask 13.2 / 13.3）。
 *
 * 职责：
 * - 维护 segments 状态数组（每段独立 status/task/result）
 * - 监听父任务完成后，自动更新第 0 段状态
 * - 提供 regenerateSegment 函数：调用 continueLongVideo 重生成指定段
 * - 重生成段任务轮询，更新对应 segment 状态
 * - 完成后同步到主 completedVideos（用于统一结果展示）
 *
 * 设计意图：
 * - 与 useVideoPolling 解耦：useVideoPolling 负责首次串行续写全部段
 * - 本 Hook 负责分段状态视图 + 用户主动重生成单段
 */
export function useLongVideoSegments({
  parentTaskId,
  totalSegments,
  segmentDuration,
  continueDto,
  setCompletedVideos,
  message,
}: UseLongVideoSegmentsParams) {
  const [segments, setSegments] = useState<LongVideoSegment[]>([]);
  const [regeneratingSegmentIndex, setRegeneratingSegmentIndex] = useState<number | null>(null);
  const regenPollTimerRef = useRef<ReturnType<typeof setTimeout>>();

  // 初始化 segments 数组
  useEffect(() => {
    if (totalSegments <= 0) {
      setSegments([]);
      return;
    }
    setSegments(
      Array.from({ length: totalSegments }, (_, i) => ({
        segmentIndex: i,
        duration: segmentDuration,
        status: 'pending' as const,
      })),
    );
  }, [totalSegments, segmentDuration]);

  /**
   * 标记指定段为已完成。
   * 由 useVideoPolling 在每段轮询到 completed 时调用。
   */
  const markSegmentCompleted = useCallback(
    (segmentIndex: number, task: AiTask, result: VideoGenerationResult) => {
      setSegments((prev) =>
        prev.map((s) =>
          s.segmentIndex === segmentIndex
            ? { ...s, status: 'completed', task, result }
            : s,
        ),
      );
    },
    [],
  );

  /**
   * 标记指定段为失败。
   */
  const markSegmentFailed = useCallback((segmentIndex: number, task?: AiTask) => {
    setSegments((prev) =>
      prev.map((s) =>
        s.segmentIndex === segmentIndex
          ? { ...s, status: 'failed', task }
          : s,
      ),
    );
  }, []);

  /**
   * 标记指定段为生成中。
   */
  const markSegmentProcessing = useCallback((segmentIndex: number, task?: AiTask) => {
    setSegments((prev) =>
      prev.map((s) =>
        s.segmentIndex === segmentIndex
          ? { ...s, status: 'processing', task }
          : s,
      ),
    );
  }, []);

  /**
   * 重生成指定段。
   *
   * 实现链路：
   * 1. 调用 POST /ai/video/continue/:parentTaskId，传入 segmentIndex + totalSegments + tailFrameUrl
   *    - tailFrameUrl：取该段前一段（segmentIndex-1）的尾帧 URL，第 0 段用父任务首帧
   *    - 若没有 tailFrameUrl，无法续写，提示用户
   * 2. 后端返回新的 subTask，前端轮询其状态
   * 3. 完成后更新该段的 task 和 result
   *
   * 已知限制：第 0 段重生成需要父任务首帧 URL，目前父任务结果中无 imageUrl 字段时无法重生成第 0 段。
   */
  const regenerateSegment = useCallback(
    async (segmentIndex: number) => {
      if (!parentTaskId) {
        message.error('父任务 ID 不存在，无法重生成');
        return;
      }
      if (segmentIndex < 0 || segmentIndex >= totalSegments) {
        message.error('段索引超出范围');
        return;
      }
      if (regeneratingSegmentIndex !== null) {
        message.warning('当前已有段在重生成中，请等待完成');
        return;
      }

      // 取 tailFrameUrl：前一段的尾帧；第 0 段需要使用首帧 imageUrl
      let tailFrameUrl: string | undefined;
      if (segmentIndex === 0) {
        // 第 0 段重生成需要首帧图，从 continueDto 中取（如果有的话）
        tailFrameUrl = continueDto?.imageUrl;
      } else {
        const prevSegment = segments[segmentIndex - 1];
        tailFrameUrl = prevSegment?.result?.tailFrameUrl;
      }
      if (!tailFrameUrl) {
        message.error(
          segmentIndex === 0
            ? '无法重生成第 1 段：缺少首帧图片，请重新提交整个长视频任务'
            : `无法重生成第 ${segmentIndex + 1} 段：缺少前一段尾帧 URL`,
        );
        return;
      }

      setRegeneratingSegmentIndex(segmentIndex);
      markSegmentProcessing(segmentIndex);

      try {
        const subTaskResult = await continueLongVideo(parentTaskId, {
          segmentIndex,
          totalSegments,
          tailFrameUrl,
          dto: continueDto,
        });
        const subTask = subTaskResult.data as unknown as AiTask;

        // 轮询 subTask
        const startTime = Date.now();
        const poll = async (): Promise<void> => {
          if (!subTask.id) return;
          try {
            const res = await getAiTaskStatus(subTask.id);
            const data = (res.data || res) as Record<string, unknown>;
            const status = data.status as string;
            const output = data.output as Record<string, unknown> | undefined;
            if (status === 'completed' && output) {
              const videoResult = output as unknown as VideoGenerationResult;
              markSegmentCompleted(segmentIndex, subTask, videoResult);
              setCompletedVideos((prev) => [{ task: subTask, result: videoResult }, ...prev]);
              message.success(`第 ${segmentIndex + 1} 段重新生成完成`);
              setRegeneratingSegmentIndex(null);
              return;
            }
            if (status === 'failed') {
              markSegmentFailed(segmentIndex, subTask);
              message.error(`第 ${segmentIndex + 1} 段重新生成失败`);
              setRegeneratingSegmentIndex(null);
              return;
            }
          } catch {
            // 单次轮询错误忽略
          }
          const elapsed = Date.now() - startTime;
          const interval = elapsed < 30000 ? 3000 : elapsed < 120000 ? 10000 : 30000;
          regenPollTimerRef.current = setTimeout(poll, interval);
        };

        regenPollTimerRef.current = setTimeout(poll, 3000);
      } catch (err) {
        markSegmentFailed(segmentIndex);
        setRegeneratingSegmentIndex(null);
        throw err;
      }
    },
    [
      parentTaskId,
      totalSegments,
      segments,
      regeneratingSegmentIndex,
      continueDto,
      markSegmentProcessing,
      markSegmentCompleted,
      markSegmentFailed,
      setCompletedVideos,
      message,
    ],
  );

  // 清理轮询定时器
  useEffect(() => {
    return () => {
      if (regenPollTimerRef.current) clearTimeout(regenPollTimerRef.current);
    };
  }, []);

  return {
    segments,
    regeneratingSegmentIndex,
    markSegmentCompleted,
    markSegmentFailed,
    markSegmentProcessing,
    regenerateSegment,
  };
}
