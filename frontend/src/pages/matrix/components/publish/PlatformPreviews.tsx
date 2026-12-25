﻿﻿﻿import React from 'react';
import { Tag, Space, Typography } from 'antd';
import {
    HeartOutlined,
    MessageOutlined,
    ShareAltOutlined,
    PlayCircleOutlined,
    VideoCameraOutlined,
    PictureOutlined,
} from '@ant-design/icons';
import type { Content } from '@/types/content';

const { Text, Paragraph } = Typography;

/**
 * Task 16.4: 抖音 9:16 竖屏视频预览
 *
 * 设计意图：模拟抖音 App 的竖屏视频播放界面，
 * 9:16 比例 + 右侧互动按钮栏 + 底部文案区
 */
export const DouyinPreview: React.FC<{ content: Content }> = ({ content }) => {
    const videoUrl = content.metadata?.videoUrl;
    const coverUrl = content.metadata?.coverUrl;
    return (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '12px 0' }}>
            <div
                style={{
                    width: 180,
                    height: 320,
                    borderRadius: 12,
                    background: coverUrl
                        ? `linear-gradient(180deg, rgba(26,26,30,0.1) 0%, rgba(26,26,30,0.6) 100%), url(${coverUrl}) center/cover`
                        : 'linear-gradient(135deg, #f5f3ef 0%, #e8e6e2 100%)',
                    position: 'relative',
                    overflow: 'hidden',
                    boxShadow: '0 4px 16px rgba(26,26,30,0.08)',
                }}
            >
                {!videoUrl && (
                    <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}>
                        <PlayCircleOutlined style={{ fontSize: 32, color: 'rgba(255,255,255,0.7)' }} />
                    </div>
                )}
                {/* 右侧互动按钮栏 */}
                <div style={{ position: 'absolute', right: 8, bottom: 60, display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <HeartOutlined style={{ fontSize: 20, color: '#E85D5D' }} />
                        <Text style={{ fontSize: 10, color: '#fff' }}>赞</Text>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <MessageOutlined style={{ fontSize: 20, color: '#fff' }} />
                        <Text style={{ fontSize: 10, color: '#fff' }}>评</Text>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <ShareAltOutlined style={{ fontSize: 20, color: '#fff' }} />
                        <Text style={{ fontSize: 10, color: '#fff' }}>转</Text>
                    </div>
                </div>
                {/* 底部文案区 */}
                <div style={{ position: 'absolute', left: 12, right: 48, bottom: 12 }}>
                    <Text strong style={{ fontSize: 12, color: '#fff', display: 'block', marginBottom: 4 }}>
                        @{content.title?.slice(0, 12) || '用户名'}
                    </Text>
                    <Paragraph style={{ fontSize: 11, color: 'rgba(255,255,255,0.9)', margin: 0, lineHeight: 1.4 }} ellipsis={{ rows: 2 }}>
                        {content.body?.slice(0, 60) || '内容文案预览...'}
                    </Paragraph>
                </div>
            </div>
        </div>
    );
};

/**
 * Task 16.4: 小红书 9 图网格预览
 *
 * 设计意图：模拟小红书的图文卡片布局，
 * 3×3 图片网格 + 底部标题与标签
 */
export const XiaohongshuPreview: React.FC<{ content: Content }> = ({ content }) => {
    const imageUrl = content.metadata?.coverUrl || content.metadata?.imageUrl;
    return (
        <div style={{ padding: '12px 0' }}>
            <div
                style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: 4,
                    maxWidth: 280,
                    margin: '0 auto',
                }}
            >
                {Array.from({ length: 9 }).map((_, i) => (
                    <div
                        key={i}
                        style={{
                            aspectRatio: '1',
                            borderRadius: 6,
                            background: imageUrl && i === 0
                                ? `url(${imageUrl}) center/cover`
                                : `linear-gradient(135deg, #faf9f7 ${i * 3}%, #f0eee9 100%)`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        {i === 0 && imageUrl ? null : <PictureOutlined style={{ fontSize: 16, color: '#d0d0d0' }} />}
                    </div>
                ))}
            </div>
            <div style={{ maxWidth: 280, margin: '12px auto 0' }}>
                <Text strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>
                    {content.title || '小红书标题预览'}
                </Text>
                <Space size={4} wrap>
                    {(content.hashtags || ['好物推荐', '生活日常']).slice(0, 4).map((tag: string) => (
                        <Tag key={tag} style={{ fontSize: 10, borderRadius: 4, background: '#fff5f5', border: 'none', color: '#E85D5D' }}>
                            #{tag}
                        </Tag>
                    ))}
                </Space>
            </div>
        </div>
    );
};

/**
 * Task 16.4: 微信视频号卡片预览
 *
 * 设计意图：模拟视频号的消息流卡片，
 * 顶部账号信息 + 中部视频缩略图 + 底部互动
 */
export const WechatChannelPreview: React.FC<{ content: Content }> = ({ content }) => {
    const coverUrl = content.metadata?.coverUrl;
    return (
        <div style={{ padding: '12px 0', maxWidth: 320, margin: '0 auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'linear-gradient(135deg, #3D7A6E 0%, #5a9b8e 100%)' }} />
                <div>
                    <Text strong style={{ fontSize: 13, display: 'block' }}>视频号名称</Text>
                    <Text type="secondary" style={{ fontSize: 11 }}>推荐</Text>
                </div>
            </div>
            <div
                style={{
                    width: '100%',
                    aspectRatio: '16:9',
                    borderRadius: 8,
                    background: coverUrl
                        ? `url(${coverUrl}) center/cover`
                        : 'linear-gradient(135deg, #f5f3ef 0%, #e8e6e2 100%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    position: 'relative',
                }}
            >
                <PlayCircleOutlined style={{ fontSize: 36, color: 'rgba(255,255,255,0.8)' }} />
            </div>
            <Text style={{ fontSize: 13, display: 'block', margin: '8px 0 6px' }}>
                {content.title || '视频号标题预览'}
            </Text>
            <Space size={16}>
                <Space size={4}>
                    <HeartOutlined style={{ fontSize: 14, color: '#8c8c8c' }} />
                    <Text type="secondary" style={{ fontSize: 11 }}>点赞</Text>
                </Space>
                <Space size={4}>
                    <MessageOutlined style={{ fontSize: 14, color: '#8c8c8c' }} />
                    <Text type="secondary" style={{ fontSize: 11 }}>评论</Text>
                </Space>
            </Space>
        </div>
    );
};

/**
 * Task 16.4: B站 16:9 横屏视频预览
 *
 * 设计意图：模拟 B站视频卡片，
 * 16:9 缩略图 + 标题 + 播放量/弹幕数
 */
export const BilibiliPreview: React.FC<{ content: Content }> = ({ content }) => {
    const coverUrl = content.metadata?.coverUrl;
    return (
        <div style={{ padding: '12px 0', maxWidth: 320, margin: '0 auto' }}>
            <div
                style={{
                    width: '100%',
                    aspectRatio: '16:9',
                    borderRadius: 6,
                    background: coverUrl
                        ? `url(${coverUrl}) center/cover`
                        : 'linear-gradient(135deg, #f0f4fa 0%, #e0e8f2 100%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    position: 'relative',
                }}
            >
                <PlayCircleOutlined style={{ fontSize: 40, color: 'rgba(74,111,165,0.6)' }} />
                <div style={{ position: 'absolute', right: 6, bottom: 6, background: 'rgba(0,0,0,0.6)', borderRadius: 3, padding: '1px 4px' }}>
                    <Text style={{ fontSize: 10, color: '#fff' }}>12:34</Text>
                </div>
            </div>
            <Paragraph strong style={{ fontSize: 13, margin: '8px 0 4px', lineHeight: 1.4 }} ellipsis={{ rows: 2 }}>
                {content.title || 'B站视频标题预览'}
            </Paragraph>
            <Space size={12}>
                <Text type="secondary" style={{ fontSize: 11 }}>
                    <VideoCameraOutlined /> UP主名称
                </Text>
            </Space>
            <div style={{ marginTop: 4 }}>
                <Space size={12}>
                    <Text type="secondary" style={{ fontSize: 11 }}>播放 1.2万</Text>
                    <Text type="secondary" style={{ fontSize: 11 }}>弹幕 56</Text>
                </Space>
            </div>
        </div>
    );
};
