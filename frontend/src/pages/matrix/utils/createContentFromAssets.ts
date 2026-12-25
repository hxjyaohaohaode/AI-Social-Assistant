/**
 * 从素材创建内容草稿的工具函数
 *
 * 设计意图：将 publish.tsx 中冗长的 handlePickAssets 逻辑抽出为独立工具，
 * 让主页面文件保持 ≤300 行（设计规范要求）。
 *
 * 业务规则：
 *   - 单个图片素材：contentType='image'，metadata.imageUrl = asset.url
 *   - 单个视频素材：contentType='video'，metadata.videoUrl = asset.url + coverUrl + duration
 *   - 单个文案素材：contentType='article'，body = fetch url 获取的文本内容
 *   - 多个素材：contentType='mixed'，metadata.assets 包含全部素材引用
 *
 * 信息来源：原 publish.tsx 的 handlePickAssets 实现
 */
import { createContent } from '@/services/content';
import type { Asset } from '@/services/assets';
import type { Content, ContentCreateParams } from '@/types/content';
import { fetchWithTimeout } from '@/utils/fetch-with-timeout';

/**
 * 根据素材列表创建对应类型的内容草稿
 *
 * @param assets 用户在素材选择器中选中的素材列表
 * @returns 创建成功后的 Content 实体
 * @throws 当后端创建失败时抛出错误（含后端错误消息）
 */
export async function createContentFromAssets(assets: Asset[]): Promise<Content> {
    let createParams: ContentCreateParams;

    if (assets.length === 1) {
        const asset = assets[0];
        if (asset.fileType === 'image') {
            createParams = {
                title: asset.fileName,
                contentType: 'image',
                metadata: {
                    imageUrl: asset.url,
                    width: asset.width,
                    height: asset.height,
                    source: 'assets/image',
                    assetId: asset.id,
                },
            };
        } else if (asset.fileType === 'video') {
            createParams = {
                title: asset.fileName,
                contentType: 'video',
                metadata: {
                    videoUrl: asset.url,
                    coverUrl: asset.thumbnailUrl || '',
                    duration: asset.duration,
                    source: 'assets/video',
                    assetId: asset.id,
                },
            };
        } else {
            // 文案素材：fetch url 获取文本内容作为 body
            // 2026-08-22：改用带超时封装，避免网络异常时永久挂起
            let body = '';
            try {
                const res = await fetchWithTimeout(asset.url, { credentials: 'include' });
                if (res.ok) {
                    body = await res.text();
                }
            } catch {
                // fetch 失败时 body 留空，用户可在内容编辑中手动补充
            }
            createParams = {
                title: asset.fileName,
                body,
                contentType: 'article',
                metadata: { source: 'assets/document', assetId: asset.id },
            };
        }
    } else {
        // 多选：创建混合内容
        createParams = {
            title: `来自素材库的混合内容（${assets.length}个素材）`,
            contentType: 'mixed',
            metadata: {
                source: 'assets/mixed',
                assets: assets.map((a) => ({
                    id: a.id,
                    url: a.url,
                    type: a.fileType,
                    fileName: a.fileName,
                    thumbnailUrl: a.thumbnailUrl,
                })),
            },
        };
    }

    const result = await createContent(createParams);
    if (!result.data) {
        throw new Error('创建内容草稿失败：后端未返回数据');
    }
    return result.data;
}
