/**
 * 选题规划页 - 局部类型定义。
 *
 * 设计意图：
 *   集中定义本页面专用的表单值类型，避免在主组件与 Modal 子组件间重复声明。
 */

/** 创建选题表单值（与 antd Form 配合使用） */
export interface CreateTopicFormValues {
    title: string;
    description: string;
    platform: string;
    keywords?: string[];
    differentiation?: string;
    targetAudience?: string;
}
