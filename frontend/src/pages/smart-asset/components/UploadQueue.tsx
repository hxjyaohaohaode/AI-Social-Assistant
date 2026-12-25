/**
 * 智能素材库上传页 — 上传队列卡片（含单任务项 UploadTaskItem）。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 展开层信息：文件队列 + 类型识别 + 进度条 + 操作
 *   2. Spring 动效：错峰入场，最多 8 项后延迟不再增加（第六章 6.4）
 *   3. 玻璃质感容器 + 无边框设计（第七章 7.1）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Button, Card, Progress, Space, Tag, Typography } from 'antd';
import Icon from '@/components/Icon';
import type { SmartAssetType } from '@/services/smart-asset';

const { Text } = Typography;

/** 单文件上传任务状态 */
export type UploadStatus = 'pending' | 'uploading' | 'success' | 'error';

/** 单个上传任务的数据结构 */
export interface UploadTask {
    uid: string;
    file: File;
    type: SmartAssetType;
    status: UploadStatus;
    progress: number;
    assetId?: string;
    error?: string;
}

/** UploadQueue 组件 Props */
export interface UploadQueueProps {
    tasks: UploadTask[];
    uploading: boolean;
    successCount: number;
    pendingCount: number;
    errorCount: number;
    overallProgress: number;
    onUploadAll: () => void;
    onAbort: () => void;
    onClear: () => void;
    onRemove: (uid: string) => void;
    onRecognize: (assetId?: string) => void;
}

/** 单个上传任务项（内部子组件，不导出） */
const UploadTaskItem: React.FC<{
    task: UploadTask;
    index: number;
    onRemove: (uid: string) => void;
    onRecognize: (assetId?: string) => void;
}> = ({ task, index, onRemove, onRecognize }) => {
    return (
        <div
            style={{
                padding: '12px 16px',
                background: 'rgba(245, 243, 239, 0.72)',
                borderRadius: 10,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                transition: 'transform 0.3s var(--spring-medium), box-shadow 0.3s var(--spring-medium)',
                animation: `pageEnter 0.4s ${Math.min(index, 8) * 40}ms var(--spring-medium) both`,
            }}
            onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px)';
                e.currentTarget.style.boxShadow = '0 6px 14px rgba(26, 26, 30, 0.06)';
            }}
            onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = '0 1px 2px rgba(26, 26, 30, 0.04)';
            }}
        >
            <Space style={{ width: '100%', justifyContent: 'space-between' }} align="center">
                <Space>
                    <Icon name={task.type === 'image' ? 'Image' : 'Video'} size={16} color="#4A6FA5" />
                    <Text ellipsis style={{ maxWidth: 280 }} title={task.file.name}>
                        {task.file.name}
                    </Text>
                    <Tag>{(task.file.size / 1024 / 1024).toFixed(2)} MB</Tag>
                    <Tag color={task.type === 'image' ? 'blue' : 'purple'}>
                        {task.type === 'image' ? '图片' : '视频'}
                    </Tag>
                </Space>
                <Space>
                    {task.status === 'success' && (
                        <>
                            <Tag color="success">已上传</Tag>
                            <Button
                                size="small"
                                type="link"
                                icon={React.createElement(Icon, { name: 'Sparkles', size: 14 })}
                                onClick={() => onRecognize(task.assetId)}
                            >
                                触发识别
                            </Button>
                        </>
                    )}
                    {task.status === 'error' && (
                        <Tag color="error" title={task.error}>
                            失败
                        </Tag>
                    )}
                    {task.status === 'pending' && <Tag>待上传</Tag>}
                    {task.status !== 'uploading' && (
                        <Button
                            size="small"
                            type="text"
                            icon={React.createElement(Icon, { name: 'Close', size: 14 })}
                            onClick={() => onRemove(task.uid)}
                        />
                    )}
                </Space>
            </Space>
            {task.status === 'uploading' && (
                <Progress percent={task.progress} size="small" status="active" />
            )}
            {task.status === 'error' && (
                <Text type="danger" style={{ fontSize: 12 }}>
                    {task.error}
                </Text>
            )}
        </div>
    );
};

/** 上传队列卡片组件 */
const UploadQueue: React.FC<UploadQueueProps> = ({
    tasks,
    uploading,
    successCount,
    pendingCount,
    errorCount,
    overallProgress,
    onUploadAll,
    onAbort,
    onClear,
    onRemove,
    onRecognize,
}) => {
    if (tasks.length === 0) return null;

    return (
        <Card
            title={
                <Space>
                    <Icon name="List" size={16} />
                    <span>上传队列（{tasks.length}）</span>
                    {successCount > 0 && <Tag color="success">成功 {successCount}</Tag>}
                    {pendingCount > 0 && <Tag color="processing">待传 {pendingCount}</Tag>}
                    {errorCount > 0 && <Tag color="error">失败 {errorCount}</Tag>}
                </Space>
            }
            extra={
                <Space>
                    {!uploading ? (
                        <Button
                            type="primary"
                            icon={React.createElement(Icon, { name: 'Upload' })}
                            onClick={onUploadAll}
                            disabled={pendingCount === 0}
                        >
                            上传全部
                        </Button>
                    ) : (
                        <Button danger onClick={onAbort}>
                            中止
                        </Button>
                    )}
                    <Button onClick={onClear}>清空</Button>
                </Space>
            }
            style={{
                background: 'rgba(250, 249, 247, 0.85)',
                backdropFilter: 'blur(12px)',
                borderRadius: 16,
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                marginBottom: 24,
            }}
        >
            {uploading && (
                <div style={{ marginBottom: 16 }}>
                    <Progress percent={overallProgress} status="active" />
                </div>
            )}
            <Space direction="vertical" style={{ width: '100%' }} size={12}>
                {tasks.map((task, idx) => (
                    <UploadTaskItem
                        key={task.uid}
                        task={task}
                        index={idx}
                        onRemove={onRemove}
                        onRecognize={onRecognize}
                    />
                ))}
            </Space>
        </Card>
    );
};

export default UploadQueue;
