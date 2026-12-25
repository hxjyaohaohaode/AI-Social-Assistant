import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import {
    SearchResult,
    CozePlatform,
} from '../dto/coze-search.dto';

/**
 * Coze 搜索结果归一化与工具方法子服务
 *
 * 职责：
 *   - 将 Coze 工作流的原始输出归一化为 SearchResult[]
 *   - 兼容多种字段命名（id/note_id、title/name、likes/like_count 等）
 *   - 提供搜索关键词校验等通用工具方法
 *
 * 设计意图：从 CozeSearchService 中拆分出"纯数据处理"逻辑，无外部依赖，便于单测。
 */
@Injectable()
export class CozeSearchParserService {
    private readonly logger = new Logger(CozeSearchParserService.name);

    /**
     * 归一化 Coze 工作流输出为 SearchResult[]
     *
     * Coze data 字段通常是 JSON 字符串，需二次解析。
     * 兼容多种字段命名：
     *   - id / platformContentId / content_id / note_id
     *   - title / name / desc
     *   - author / authorName / author_name / nickname
     *   - content / description / text / desc
     *   - likes / like_count / digg_count / liked_count
     *   - comments / comment_count
     *   - shares / share_count / forward_count
     *   - saves / collect_count / favorite_count
     *   - publishedAt / publish_time / publishTime / create_time
     *   - url / link / share_url / permalink
     *   - thumbnail / cover / cover_url / coverUrl
     *   - tags / topics / tag_list
     */
    normalizeSearchResults(
        rawData: unknown,
        platform: CozePlatform,
    ): SearchResult[] {
        if (!rawData) return [];

        let parsed: unknown = rawData;
        if (typeof rawData === 'string') {
            try {
                parsed = JSON.parse(rawData);
            } catch {
                this.logger.warn(`Coze 输出非合法 JSON，原始字符串: ${rawData.slice(0, 200)}`);
                return [];
            }
        }

        // 兼容包装层：{ output: "..." } / { data: [...] } / { items: [...] } / { contents: [...] }
        const unwrapped =
            parsed && typeof parsed === 'object' && 'output' in parsed
                ? (() => {
                    try {
                        const o = (parsed as Record<string, unknown>).output;
                        return typeof o === 'string' ? JSON.parse(o) : o;
                    } catch {
                        return parsed;
                    }
                })()
                : parsed;

        const array = this.extractArray(unwrapped);
        if (!array) return [];

        return array
            .map((item) => this.normalizeItem(item, platform))
            .filter((item): item is SearchResult => item !== null);
    }

    private extractArray(data: unknown): unknown[] | null {
        if (Array.isArray(data)) return data;
        if (data && typeof data === 'object') {
            const obj = data as Record<string, unknown>;
            if (Array.isArray(obj.items)) return obj.items;
            if (Array.isArray(obj.contents)) return obj.contents;
            if (Array.isArray(obj.data)) return obj.data;
            if (Array.isArray(obj.list)) return obj.list;
            if (Array.isArray(obj.results)) return obj.results;
        }
        return null;
    }

    private normalizeItem(
        raw: unknown,
        platform: CozePlatform,
    ): SearchResult | null {
        if (!raw || typeof raw !== 'object') return null;
        const item = raw as Record<string, unknown>;

        const id = String(
            item.id ?? item.platformContentId ?? item.content_id ?? item.note_id ?? '',
        );
        if (!id) return null;

        const content = String(
            item.content ?? item.description ?? item.text ?? item.desc ?? '',
        );
        const title = String(
            item.title ?? item.name ?? item.desc ?? content.slice(0, 40) ?? '',
        );

        return {
            id,
            platform,
            title,
            author: String(
                item.author ?? item.authorName ?? item.author_name ?? item.nickname ?? '未知',
            ),
            content,
            likes: this.toNumber(item.likes ?? item.like_count ?? item.digg_count ?? item.liked_count),
            comments: this.toNumber(item.comments ?? item.comment_count),
            shares: this.toOptionalNumber(item.shares ?? item.share_count ?? item.forward_count),
            saves: this.toOptionalNumber(item.saves ?? item.collect_count ?? item.favorite_count),
            publishedAt: String(
                item.publishedAt ?? item.publish_time ?? item.publishTime ?? item.create_time ?? '',
            ),
            url: String(item.url ?? item.link ?? item.share_url ?? item.permalink ?? ''),
            thumbnail: this.toOptionalString(item.thumbnail ?? item.cover ?? item.cover_url ?? item.coverUrl),
            tags: this.toStringArray(item.tags ?? item.topics ?? item.tag_list),
        };
    }

    private toNumber(value: unknown): number {
        if (value === null || value === undefined) return 0;
        const n = Number(value);
        return Number.isFinite(n) ? n : 0;
    }

    private toOptionalNumber(value: unknown): number | undefined {
        if (value === null || value === undefined) return undefined;
        const n = Number(value);
        return Number.isFinite(n) ? n : undefined;
    }

    private toOptionalString(value: unknown): string | undefined {
        if (value === null || value === undefined || value === '') return undefined;
        return String(value);
    }

    private toStringArray(value: unknown): string[] | undefined {
        if (Array.isArray(value)) return value.map((v) => String(v));
        if (typeof value === 'string') {
            return value
                .split(/[,，#]/)
                .map((s) => s.trim())
                .filter(Boolean);
        }
        return undefined;
    }

    /**
     * 校验搜索关键词非空
     */
    validateQuery(query: string): void {
        if (!query || typeof query !== 'string' || query.trim().length === 0) {
            throw new BadRequestException('搜索关键词不能为空');
        }
    }
}
