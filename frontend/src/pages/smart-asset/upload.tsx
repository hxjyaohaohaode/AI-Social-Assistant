/**
 * 智能素材库 — 上传页
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层：大尺寸拖拽上传区域（首屏视觉焦点）
 *   2. 展开层：文件队列 + 类型识别 + 进度条 + 识别模式选择
 *   3. 深化层：上传完成后显示识别选项与跳转入口
 *   4. 浅色配色，无边框设计，玻璃质感容器
 *   5. Spring 动效，进度条丝滑过渡
 *
 * 后端接口：POST /api/smart-assets/upload（multipart/form-data）
 *
 * 子组件：
 *   - UploadDropzone        拖拽上传区
 *   - RecognitionModeCard   AI 识别模式选择
 *   - UploadQueue           上传队列（含 UploadTaskItem）
 *   - UploadSuccessCard     上传完成入口卡片
 */
import React, { useState, useCallback, useRef } from 'react';
import { App, Empty, Typography, Upload } from 'antd';
import type { UploadProps } from 'antd';
import { useNavigate } from 'react-router-dom';
import {
    uploadSmartAsset,
    type RecognitionMode,
} from '@/services/smart-asset';
import { detectType, extractErr } from './utils';
import { MAX_UPLOAD_BYTES } from './constants';
import UploadDropzone from './components/UploadDropzone';
import RecognitionModeCard from './components/RecognitionModeCard';
import UploadQueue, { type UploadTask } from './components/UploadQueue';
import UploadSuccessCard from './components/UploadSuccessCard';

const { Title, Paragraph } = Typography;

const SmartAssetUploadPage: React.FC = () => {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const [tasks, setTasks] = useState<UploadTask[]>([]);
    const [recognitionMode, setRecognitionMode] = useState<RecognitionMode>('manual_single');
    const [uploading, setUploading] = useState(false);
    const abortRef = useRef<boolean>(false);

    /** 上传单个文件 */
    const uploadOne = useCallback(
        async (task: UploadTask): Promise<void> => {
            try {
                setTasks((prev) =>
                    prev.map((t) =>
                        t.uid === task.uid ? { ...t, status: 'uploading', progress: 10 } : t,
                    ),
                );
                // 模拟进度（实际单文件上传无分片，需手动推进进度条）
                const timer = setInterval(() => {
                    setTasks((prev) =>
                        prev.map((t) => {
                            if (t.uid !== task.uid) return t;
                            if (t.progress >= 80) return t;
                            return { ...t, progress: t.progress + 10 };
                        }),
                    );
                }, 200);

                const result = await uploadSmartAsset({
                    file: task.file,
                    type: task.type,
                    source: 'upload',
                });

                clearInterval(timer);

                setTasks((prev) =>
                    prev.map((t) =>
                        t.uid === task.uid
                            ? { ...t, status: 'success', progress: 100, assetId: result.entity.id }
                            : t,
                    ),
                );

                if (result.duplicated) {
                    message.warning(`文件「${task.file.name}」已存在，命中去重`);
                } else {
                    message.success(`「${task.file.name}」上传成功`);
                }
            } catch (err) {
                setTasks((prev) =>
                    prev.map((t) =>
                        t.uid === task.uid
                            ? { ...t, status: 'error', error: extractErr(err) }
                            : t,
                    ),
                );
                message.error(`「${task.file.name}」上传失败：${extractErr(err)}`);
            }
        },
        [message],
    );

    /** 批量上传所有 pending 任务 */
    const handleUploadAll = useCallback(async () => {
        const pending = tasks.filter((t) => t.status === 'pending');
        if (pending.length === 0) {
            message.info('没有待上传的文件');
            return;
        }
        setUploading(true);
        abortRef.current = false;
        try {
            // 串行上传，避免并发冲突
            for (const task of pending) {
                if (abortRef.current) break;
                await uploadOne(task);
            }
        } finally {
            setUploading(false);
        }
    }, [tasks, uploadOne, message]);

    /** 中止上传 */
    const handleAbort = () => {
        abortRef.current = true;
        setUploading(false);
        message.info('已中止后续上传');
    };

    /** 清空列表 */
    const handleClear = () => {
        setTasks([]);
    };

    /** 文件选择回调 */
    const handleBeforeUpload: UploadProps['beforeUpload'] = (file) => {
        const detected = detectType(file.type);
        if (!detected) {
            message.error(`不支持的文件类型：${file.type || '未知'}`);
            return Upload.LIST_IGNORE;
        }
        if (file.size > MAX_UPLOAD_BYTES) {
            message.error(`文件过大：${file.name}（最大 500MB）`);
            return Upload.LIST_IGNORE;
        }
        const task: UploadTask = {
            uid: `${file.uid || `${file.name}-${Date.now()}`}`,
            file,
            type: detected,
            status: 'pending',
            progress: 0,
        };
        setTasks((prev) => [...prev, task]);
        return false; // 阻止 antd 自动上传
    };

    /** 移除任务 */
    const handleRemove = (uid: string) => {
        setTasks((prev) => prev.filter((t) => t.uid !== uid));
    };

    /** 跳转到详情页触发识别 */
    const handleRecognize = (assetId?: string) => {
        if (!assetId) return;
        navigate(`/smart-assets/${assetId}?action=recognize`);
    };

    const successCount = tasks.filter((t) => t.status === 'success').length;
    const pendingCount = tasks.filter((t) => t.status === 'pending').length;
    const errorCount = tasks.filter((t) => t.status === 'error').length;
    const overallProgress =
        tasks.length === 0
            ? 0
            : Math.round(tasks.reduce((sum, t) => sum + t.progress, 0) / tasks.length);

    return (
        <div className="page-container" style={{ maxWidth: '100%', padding: '24px 32px' }}>
            <Title level={3} style={{ marginBottom: 4 }}>
                上传智能素材
            </Title>
            <Paragraph type="secondary" style={{ marginBottom: 24 }}>
                支持图片（JPG/PNG/GIF/WebP，最大 20MB）与视频（MP4/MOV，最大 500MB），可批量上传
            </Paragraph>

            <UploadDropzone beforeUpload={handleBeforeUpload} />

            <RecognitionModeCard value={recognitionMode} onChange={setRecognitionMode} />

            <UploadQueue
                tasks={tasks}
                uploading={uploading}
                successCount={successCount}
                pendingCount={pendingCount}
                errorCount={errorCount}
                overallProgress={overallProgress}
                onUploadAll={handleUploadAll}
                onAbort={handleAbort}
                onClear={handleClear}
                onRemove={handleRemove}
                onRecognize={handleRecognize}
            />

            <UploadSuccessCard
                successCount={successCount}
                onGoToAssets={() => navigate('/smart-assets')}
                onGoToCreate={() => navigate('/smart-assets/semantic-create')}
            />

            {tasks.length === 0 && (
                <Empty description="尚未选择文件" style={{ padding: 48 }} />
            )}
        </div>
    );
};

export default SmartAssetUploadPage;
