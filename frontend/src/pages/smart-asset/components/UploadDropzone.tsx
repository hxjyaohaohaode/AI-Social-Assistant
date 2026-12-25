/**
 * 智能素材库上传页 — 拖拽上传区组件。
 *
 * 设计意图（遵循《界面设计规范.md》）：
 *   1. 钩子层视觉焦点：大尺寸拖拽区域为整页的视觉锚点
 *   2. 玻璃质感：rgba(245,243,239,0.6) + backdrop-filter blur(12px)（第四章 4.2）
 *   3. 无边框设计：仅以 1px 虚线透明边框暗示可拖拽区域（第七章 7.1）
 *
 * 信息时效：截至 2026-07-23
 */
import React from 'react';
import { Upload } from 'antd';
import type { UploadProps } from 'antd';
import { InboxOutlined } from '@ant-design/icons';

const { Dragger } = Upload;

/** UploadDropzone 组件 Props */
export interface UploadDropzoneProps {
    /** 文件选择前置回调（返回 false 阻止 antd 自动上传，返回 LIST_IGNORE 拒收） */
    beforeUpload: UploadProps['beforeUpload'];
}

/** 拖拽上传区域组件（仅 UI，不含状态） */
const UploadDropzone: React.FC<UploadDropzoneProps> = ({ beforeUpload }) => {
    const draggerProps: UploadProps = {
        name: 'file',
        multiple: true,
        showUploadList: false,
        beforeUpload,
        accept: 'image/jpeg,image/png,image/gif,image/webp,video/mp4,video/quicktime',
    };

    return (
        <Dragger
            {...draggerProps}
            style={{
                background: 'rgba(245, 243, 239, 0.6)',
                backdropFilter: 'blur(12px)',
                borderRadius: 16,
                border: '1px dashed rgba(74, 111, 165, 0.18)',
                boxShadow: '0 1px 2px rgba(26, 26, 30, 0.04)',
                padding: '32px 24px',
                marginBottom: 24,
            }}
        >
            <p className="ant-upload-drag-icon">
                <InboxOutlined style={{ color: '#4A6FA5', fontSize: 48 }} />
            </p>
            <p className="ant-upload-text" style={{ fontSize: 16, color: '#1A1A1E' }}>
                点击或拖拽文件到此处上传
            </p>
            <p className="ant-upload-hint" style={{ color: '#8E8D89' }}>
                支持 JPG / PNG / GIF / WebP / MP4 / MOV，可同时选择多个文件
            </p>
        </Dragger>
    );
};

export default UploadDropzone;
