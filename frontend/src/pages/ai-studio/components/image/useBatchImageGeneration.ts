import { useState, useRef, useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { App } from 'antd';
import { generateImage, getAiTaskStatus } from '@/services/ai';
import type { ImageGenerationParams, ImageGenerationResult, AiTask } from '@/types/ai';
import type { Asset } from '@/services/assets';
import type { BatchProgress } from './constants';

/** 从 antd App 上下文推断 message 实例类型 */
type MessageInstance = ReturnType<typeof App.useApp>['message'];

export interface CompletedImage {
  task: AiTask;
  result: ImageGenerationResult;
  /** 关联的组合标识（仅 character-scene-mix 模式有效） */
  comboLabel?: string;
}

interface UseBatchImageGenerationParams {
  setCompletedImages: Dispatch<SetStateAction<CompletedImage[]>>;
  message: MessageInstance;
}

/**
 * 批量图片生成 Hook（character-scene-mix 模式专用）。
 *
 * 职责：
 * - 遍历 N 人物 × M 场景，逐个提交图生图任务
 * - 串行轮询每个任务状态（避免并发过多导致 provider 限流）
 * - 实时更新 BatchProgress 进度
 * - 单个失败不中断整体流程，最终统计成功/失败数
 *
 * 设计意图：
 * - 不并发所有 N×M 任务：Kling/即梦等 provider 普遍有 QPS 限制，串行更稳定
 * - 失败容错：单个组合失败计入 failed，继续下一个组合
 */
export function useBatchImageGeneration({
  setCompletedImages,
  message,
}: UseBatchImageGenerationParams) {
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const cancelledRef = useRef(false);

  /**
   * 轮询单个任务直到完成或失败。
   * 自适应间隔：<30s→3s, <120s→10s, else→30s（与 useVideoPolling 一致策略）。
   */
  const pollTask = useCallback(async (taskId: string): Promise<ImageGenerationResult | null> => {
    const startTime = Date.now();
    while (!cancelledRef.current) {
      const elapsed = Date.now() - startTime;
      const interval = elapsed < 30000 ? 3000 : elapsed < 120000 ? 10000 : 30000;
      await new Promise((resolve) => { setTimeout(resolve, interval); });
      if (cancelledRef.current) return null;
      try {
        const res = await getAiTaskStatus(taskId);
        const data = (res.data || res) as Record<string, unknown>;
        const status = data.status as string;
        const output = data.output as Record<string, unknown> | undefined;
        if (status === 'completed' && output) {
          return output as unknown as ImageGenerationResult;
        }
        if (status === 'failed') {
          return null;
        }
      } catch {
        // 单次轮询失败忽略，下个周期重试
      }
    }
    return null;
  }, []);

  /**
   * 启动批量生成。
   *
   * @param characters 选定的人物素材列表
   * @param scenes 选定的场景素材列表
   * @param baseParams 基础生成参数（prompt 模板、风格、比例等）
   * @param buildComboPrompt 组合 prompt 构建函数：返回该组合的最终 prompt
   */
  const runBatch = useCallback(
    async (
      characters: Asset[],
      scenes: Asset[],
      baseParams: Omit<ImageGenerationParams, 'prompt' | 'referenceImageUrls' | 'generationMode'>,
      buildComboPrompt: (character: Asset, scene: Asset) => string,
    ) => {
      if (characters.length === 0 || scenes.length === 0) {
        message.warning('请至少选择 1 个人物素材和 1 个场景素材');
        return;
      }
      const total = characters.length * scenes.length;
      setBatchRunning(true);
      cancelledRef.current = false;
      setBatchProgress({ total, completed: 0, succeeded: 0, failed: 0 });

      let succeeded = 0;
      let failed = 0;
      let completed = 0;

      for (const character of characters) {
        for (const scene of scenes) {
          if (cancelledRef.current) break;
          const comboLabel = `${character.fileName} × ${scene.fileName}`;
          setBatchProgress({ total, completed, succeeded, failed, currentCombo: comboLabel });

          try {
            const params: ImageGenerationParams = {
              ...baseParams,
              prompt: buildComboPrompt(character, scene),
              generationMode: 'image2image',
              referenceImageUrls: [character.url, scene.url],
              count: 1,
            };
            const result = await generateImage(params);
            const task = result.data as unknown as AiTask;
            const imageResult = await pollTask(task.id);
            if (imageResult) {
              succeeded += 1;
              setCompletedImages((prev) => [{ task, result: imageResult, comboLabel }, ...prev]);
            } else {
              failed += 1;
              message.warning(`组合生成失败：${comboLabel}`);
            }
          } catch (err) {
            failed += 1;
            const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
            const backendMessage = axiosErr.response?.data?.message;
            message.warning(`组合提交失败：${comboLabel}（${backendMessage || axiosErr.message || '未知错误'}）`);
          }
          completed += 1;
          setBatchProgress({ total, completed, succeeded, failed, currentCombo: comboLabel });
        }
        if (cancelledRef.current) break;
      }

      setBatchRunning(false);
      setBatchProgress({ total, completed, succeeded, failed, currentCombo: undefined });
      if (succeeded > 0) {
        message.success(`批量生成完成：成功 ${succeeded}/${total}，失败 ${failed}`);
      } else {
        message.error('批量生成全部失败，请检查 API 配置或素材');
      }
    },
    [message, pollTask, setCompletedImages],
  );

  const cancelBatch = useCallback(() => {
    cancelledRef.current = true;
    setBatchRunning(false);
    message.info('已请求停止批量生成（当前组合完成后停止）');
  }, [message]);

  return { batchProgress, batchRunning, runBatch, cancelBatch };
}
