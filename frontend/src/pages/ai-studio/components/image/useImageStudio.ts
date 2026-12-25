/**
 * 图片生成主页面 — 状态与逻辑聚合 Hook。
 *
 * 聚合内容：
 *   - 表单状态（prompt / mode / style / ratio / count / seed / fidelity / switches）
 *   - 素材选择状态（character / scene）
 *   - 任务状态（loading / activeTask / completedImages）
 *   - 子 Hook 组合（useBatchImageGeneration / useCollectionReferencePrompt）
 *   - 单任务轮询（useEffect）
 *   - 事件处理（handleGenerate / handleCollectionSelect / handleAutoSaveChange）
 *
 * 从 image.tsx 抽离以减少主文件长度。
 */
import { useState, useEffect, useRef } from 'react';
import { App } from 'antd';
import type { CollectedContent } from '@/services/collection';
import type { Asset } from '@/services/assets';
import { generateImage, getAiTaskStatus } from '@/services/ai';
import type { ImageGenerationParams, ImageGenerationResult, AiTask } from '@/types/ai';
import {
  buildCollectionPromptText,
  useCollectionReferencePrompt,
} from '../CollectionReferenceDrawer';
import type { ImageGenerationMode } from './constants';
import { useBatchImageGeneration } from './useBatchImageGeneration';
import type { CompletedImage } from './useBatchImageGeneration';

/**
 * 图片生成工作室状态 Hook。
 *
 * 返回 UI 渲染所需的全部状态与回调；调用方无需关心轮询与批量生成细节。
 */
export function useImageStudio() {
  const { message } = App.useApp();

  // ---- 表单状态 ----
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [generationMode, setGenerationMode] = useState<ImageGenerationMode>('random');
  const [style, setStyle] = useState<string | undefined>(undefined);
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [count, setCount] = useState(1);
  const [seed, setSeed] = useState<number | undefined>(undefined);
  const [imageFidelity, setImageFidelity] = useState(0.5);
  const [optimizePrompt, setOptimizePrompt] = useState(true);
  const [autoSaveToAssets, setAutoSaveToAssets] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ai-studio-auto-save') === 'true';
    } catch {
      return false;
    }
  });

  /** 自动入库开关变更：同步 localStorage */
  const handleAutoSaveChange = (checked: boolean) => {
    setAutoSaveToAssets(checked);
    try {
      localStorage.setItem('ai-studio-auto-save', String(checked));
    } catch {
      // localStorage 不可用时静默忽略
    }
  };

  // ---- 素材选择状态 ----
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>([]);
  const [selectedCharacters, setSelectedCharacters] = useState<Asset[]>([]);
  const [selectedSceneIds, setSelectedSceneIds] = useState<string[]>([]);
  const [selectedScenes, setSelectedScenes] = useState<Asset[]>([]);

  // ---- 任务状态 ----
  const [loading, setLoading] = useState(false);
  const [activeTask, setActiveTask] = useState<AiTask | null>(null);
  const [completedImages, setCompletedImages] = useState<CompletedImage[]>([]);
  const [collectionDrawerOpen, setCollectionDrawerOpen] = useState(false);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout>>();

  // ---- 子 Hook：批量生成 ----
  const { batchProgress, batchRunning, runBatch, cancelBatch } = useBatchImageGeneration({
    setCompletedImages,
    message,
  });

  // ---- 子 Hook：采集参考提示词预填 ----
  useCollectionReferencePrompt(setPrompt);

  // ---- 手动选择采集记录后追加到 prompt ----
  const handleCollectionSelect = (content: CollectedContent) => {
    const promptText = buildCollectionPromptText(content);
    if (promptText) {
      setPrompt((prev) => (prev ? `${prev}\n${promptText}` : promptText));
    }
  };

  // ---- 单任务轮询（fixed-character / fixed-scene / random 模式） ----
  useEffect(() => {
    const enabled = !!activeTask && activeTask.status !== 'completed' && activeTask.status !== 'failed';
    if (!enabled) return;
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await getAiTaskStatus(activeTask.id);
        if (cancelled) return;
        const resultData = res.data || res;
        const status = (resultData as Record<string, unknown>).status as string;
        const output = (resultData as Record<string, unknown>).output as Record<string, unknown> | undefined;
        if (status === 'completed' && output) {
          const imageResult = output as unknown as ImageGenerationResult;
          setCompletedImages((prev) => [{ task: activeTask, result: imageResult }, ...prev]);
          setActiveTask(null);
          message.success('图片生成成功！');
          return;
        }
        if (status === 'failed') {
          message.error('图片生成失败');
          setActiveTask(null);
          return;
        }
      } catch {
        // 轮询错误忽略
      }
      if (!cancelled) {
        pollTimerRef.current = setTimeout(poll, 3000);
      }
    };
    pollTimerRef.current = setTimeout(poll, 3000);
    return () => {
      cancelled = true;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, [activeTask, message]);

  // ---- 派生状态 ----
  const isMixMode = generationMode === 'character-scene-mix';
  const isRandomMode = generationMode === 'random';
  const needCharacter = generationMode === 'fixed-character' || isMixMode;
  const needScene = generationMode === 'fixed-scene' || isMixMode;

  // ---- 事件处理：提交图片生成 ----
  const handleGenerate = async () => {
    if (!prompt.trim() && !isMixMode) {
      message.warning('请输入图片描述提示词');
      return;
    }
    if (needCharacter && selectedCharacters.length === 0) {
      message.warning('请至少选择 1 个人物素材');
      return;
    }
    if (needScene && selectedScenes.length === 0) {
      message.warning('请至少选择 1 个场景素材');
      return;
    }

    // character-scene-mix 走批量 Hook
    if (isMixMode) {
      await runBatch(
        selectedCharacters,
        selectedScenes,
        {
          negativePrompt: negativePrompt || undefined,
          style,
          aspectRatio,
          count: 1,
          seed,
          imageFidelity,
          optimizePrompt,
        },
        (character, scene) =>
          `${prompt} | 人物参考：${character.fileName} | 场景参考：${scene.fileName}`,
      );
      return;
    }

    // 单次生成：fixed-character / fixed-scene / random
    setLoading(true);
    try {
      const referenceImageUrls: string[] = [];
      if (generationMode === 'fixed-character' && selectedCharacters[0]) {
        referenceImageUrls.push(selectedCharacters[0].url);
      }
      if (generationMode === 'fixed-scene' && selectedScenes[0]) {
        referenceImageUrls.push(selectedScenes[0].url);
      }
      const backendMode = isRandomMode ? 'text2image' : 'image2image';
      const params: ImageGenerationParams = {
        prompt,
        negativePrompt: negativePrompt || undefined,
        style,
        aspectRatio,
        count,
        seed,
        generationMode: backendMode,
        referenceImageUrls: backendMode === 'image2image' ? referenceImageUrls : undefined,
        imageFidelity: backendMode === 'image2image' ? imageFidelity : undefined,
        optimizePrompt,
      };
      const result = await generateImage(params);
      const task = result.data as unknown as AiTask;
      setActiveTask(task);
      message.success('图片生成任务已提交');
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : '提交失败，请重试';
      message.error(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  const generateDisabled =
    loading ||
    batchRunning ||
    !!activeTask ||
    (needCharacter && selectedCharacters.length === 0) ||
    (needScene && selectedScenes.length === 0);

  return {
    // 表单状态
    prompt, setPrompt,
    negativePrompt, setNegativePrompt,
    generationMode, setGenerationMode,
    style, setStyle,
    aspectRatio, setAspectRatio,
    count, setCount,
    seed, setSeed,
    imageFidelity, setImageFidelity,
    optimizePrompt, setOptimizePrompt,
    autoSaveToAssets, handleAutoSaveChange,
    // 素材选择
    selectedCharacterIds, setSelectedCharacterIds,
    selectedCharacters, setSelectedCharacters,
    selectedSceneIds, setSelectedSceneIds,
    selectedScenes, setSelectedScenes,
    // 任务状态
    loading, activeTask, completedImages,
    collectionDrawerOpen, setCollectionDrawerOpen,
    // 批量
    batchProgress, batchRunning, cancelBatch,
    // 派生
    isMixMode, isRandomMode, needCharacter, needScene,
    generateDisabled,
    // 事件
    handleGenerate, handleCollectionSelect,
  };
};
