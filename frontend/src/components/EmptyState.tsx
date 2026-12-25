/**
 * 统一空状态组件（UX 优化任务 1.2 增强）
 *
 * 在原有 antd Empty 基础上，新增 type 与 preset 属性：
 *   - type：使用品牌插画集中的语义化 SVG 插画（data/search/message/task/asset/error）
 *   - preset：业务级预设，一键设置插画 + 标题 + 描述 + 默认 CTA 文案
 *
 * preset 与 type 的关系：
 *   - preset 是更高层级的业务封装（no-data/no-result/no-permission/error）
 *   - type 是底层插画选择（与 illustrationMap 一一对应）
 *   - 同时提供时，preset 的插画会被 type 覆盖（便于自定义插画时仍走预设文案）
 *
 * 使用示例：
 *   <EmptyState preset="no-data" />                            // 默认无数据预设
 *   <EmptyState preset="no-result" onRetry={refetch} />        // 搜索无结果 + 重试
 *   <EmptyState preset="error" onRetry={refetch} />            // 错误 + 重试
 *   <EmptyState preset="no-permission" />                      // 无权限
 *   <EmptyState type="asset" description="素材库为空" />        // 仅用插画
 *   <EmptyState description="自定义" image={customNode} />     // 完全自定义
 */
import React from 'react';
import { Empty, Button } from 'antd';
import { illustrationMap, type IllustrationType } from '@/assets/illustrations';

/** 业务预设类型 */
export type EmptyPreset = 'no-data' | 'no-result' | 'no-permission' | 'error';

interface PresetConfig {
  /** 对应插画类型 */
  type: IllustrationType;
  /** 默认标题（主文案） */
  title: string;
  /** 默认描述（次文案） */
  description: string;
  /** 默认重试按钮文案（仅 error/no-result 预设提供） */
  retryText?: string;
}

const PRESET_CONFIG: Record<EmptyPreset, PresetConfig> = {
  'no-data': {
    type: 'data',
    title: '暂无数据',
    description: '当前列表还没有数据，可通过创建按钮添加',
  },
  'no-result': {
    type: 'search',
    title: '未找到相关结果',
    description: '尝试调整搜索关键词或清空筛选条件',
    retryText: '清空筛选',
  },
  'no-permission': {
    type: 'message',
    title: '暂无权限',
    description: '当前账号没有访问该资源的权限，请联系管理员',
  },
  error: {
    type: 'error',
    title: '加载失败',
    description: '数据加载出现问题，请检查网络后重试',
    retryText: '重新加载',
  },
};

interface EmptyStateProps {
  /** 业务预设，一键应用插画 + 文案 + CTA */
  preset?: EmptyPreset;
  /** 描述文字（覆盖 preset.description） */
  description?: string;
  /** 标题（覆盖 preset.title），仅在提供 preset 时生效 */
  title?: string;
  /** 子节点（通常为操作按钮，与 action 二选一） */
  children?: React.ReactNode;
  /** 自定义图片节点，优先级高于 type 与 preset */
  image?: React.ReactNode;
  /** 语义化插画类型，使用品牌插画集（覆盖 preset.type） */
  type?: IllustrationType;
  /** 插画尺寸（px），默认 160 */
  imageSize?: number;
  /** 重试按钮文字（提供时自动渲染重试按钮，覆盖 preset.retryText） */
  retryText?: string;
  /** 重试回调 */
  onRetry?: () => void;
}

const EmptyState: React.FC<EmptyStateProps> = ({
  preset,
  description,
  title,
  children,
  image,
  type,
  imageSize = 160,
  retryText,
  onRetry,
}) => {
  // 解析预设配置：preset 提供默认值，显式参数可覆盖
  const presetConfig = preset ? PRESET_CONFIG[preset] : null;
  const resolvedType = type ?? presetConfig?.type;
  const resolvedDescription = description ?? presetConfig?.description ?? '暂无数据';
  const resolvedTitle = title ?? presetConfig?.title;
  const resolvedRetryText = retryText ?? presetConfig?.retryText;

  // 渲染插画：自定义 image 优先，其次 type 插画，最后 antd 默认
  const renderedImage = React.useMemo(() => {
    if (image) return image;
    if (resolvedType && illustrationMap[resolvedType]) {
      const Illustration = illustrationMap[resolvedType];
      return <Illustration size={imageSize} />;
    }
    return Empty.PRESENTED_IMAGE_SIMPLE;
  }, [image, resolvedType, imageSize]);

  // 重试按钮：仅当显式传入 onRetry 时渲染（避免无意义按钮）
  const showRetry = onRetry && resolvedRetryText;

  return (
    <div style={{ padding: '48px 0', textAlign: 'center' }} role="status" aria-live="polite">
      <Empty
        description={
          <div>
            {resolvedTitle && (
              <div style={{ color: 'var(--text-secondary, #6B6A66)', fontSize: 14, fontWeight: 500, marginBottom: 4 }}>
                {resolvedTitle}
              </div>
            )}
            <span style={{ color: 'var(--text-tertiary, #8E8D89)', fontSize: 13 }}>
              {resolvedDescription}
            </span>
          </div>
        }
        image={renderedImage}
      >
        {showRetry && (
          <div style={{ marginTop: 12 }}>
            <Button type="primary" onClick={onRetry}>
              {resolvedRetryText}
            </Button>
          </div>
        )}
        {children && <div style={{ marginTop: 12 }}>{children}</div>}
      </Empty>
    </div>
  );
};

export default EmptyState;
