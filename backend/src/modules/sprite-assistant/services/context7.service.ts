import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';

/**
 * Context7 实时文档检索服务
 *
 * 设计意图（参考 Context7 MCP 设计理念）：
 * - 接入 context7 MCP 服务检索最新官方文档，消除 LLM 幻觉
 * - 当助手不确定时，先检索文档再回答
 * - 缓存常用文档以减少 API 调用次数
 * - 失败时降级到本地知识库（fallbackKnowledge）
 *
 * 局限性声明：context7 服务的实际部署地址与 API 协议因环境而异，
 * 此处 baseUrl 基于 WebSearch 检索结果（2026-07-16）配置为 `https://context7.com/api/v2`，
 * 关键端点 `/libs/search` 与 `/context` 需实测后调整。[未经外部交叉验证]
 */
export interface DocSearchResult {
    title: string;
    url: string;
    snippet: string;
    library?: string;
    version?: string;
    publishedAt?: string;
}

export interface DocContent {
    url: string;
    title: string;
    content: string;
    fetchedAt: string;
    source: 'context7' | 'cache' | 'fallback';
}

/** Task 25.2: 库元信息（resolveLibraryId 返回结构） */
export interface LibraryMeta {
    libraryId: string;
    name: string;
    description?: string;
    version?: string;
}

interface CacheEntry {
    content: DocContent;
    expiresAt: number;
}

@Injectable()
export class Context7Service {
    private readonly logger = new Logger(Context7Service.name);
    private readonly baseUrl: string;
    private readonly apiKey?: string;
    private readonly cache = new Map<string, CacheEntry>();
    private readonly cacheTtlMs: number;
    /** Task 25.2: 库元信息缓存（libraryName → LibraryMeta），与 doc 缓存独立 */
    private readonly libraryCache = new Map<string, LibraryMeta>();

    /** 本地兜底知识库（当 context7 不可用时降级使用） */
    private readonly fallbackKnowledge: Record<string, string> = {
        'douyin.publish':
            '抖音发布需通过开放平台视频上传接口，要求 MP4 / H.264 / AAC，分辨率 720p 起，时长 15s~15min。',
        'xiaohongshu.publish':
            '小红书图文 / 视频发布通过开放 API，单图 < 5MB，视频 < 300MB 且时长 < 5min。',
        'wechat_channel.publish':
            '微信视频号发布需账号授权，建议 9:16 竖屏，单视频 < 2GB，时长 < 30min。',
    };

    constructor(
        private readonly httpService: HttpService,
        private readonly configService: ConfigService,
    ) {
        // Task 25.2: baseUrl 更新为 v2 端点（来源：WebSearch 2026-07-16）
        this.baseUrl = this.configService.get<string>(
            'CONTEXT7_BASE_URL',
            'https://context7.com/api/v2',
        );
        this.apiKey = this.configService.get<string>('CONTEXT7_API_KEY');
        // Task 25.2: 缓存 TTL 默认 24 小时（任务要求相同查询 24 小时内复用结果）
        this.cacheTtlMs = this.configService.get<number>('CONTEXT7_CACHE_TTL_MS', 86400_000);
    }

    /** 检索最新官方文档 */
    async search(query: string, library?: string): Promise<DocSearchResult[]> {
        try {
            const cacheKey = `search:${library || ''}:${query}`;
            const cached = this.getFromCache(cacheKey);
            if (cached) {
                return [{ title: cached.title, url: cached.url, snippet: cached.content.slice(0, 200) }];
            }

            const headers = this.buildHeaders();
            const response = await firstValueFrom(
                this.httpService
                    .get<{ results: DocSearchResult[] }>(`${this.baseUrl}/search`, {
                        params: { query, library },
                        headers,
                    })
                    .pipe(
                        timeout(8000),
                        catchError((err) => {
                            throw new Error(`context7 检索失败: ${err.message}`);
                        }),
                    ),
            );

            const results = response.data?.results || [];
            this.logger.log(`context7 检索返回 ${results.length} 条结果`);
            return results;
        } catch (error) {
            this.logger.warn(`context7 检索失败，降级本地知识库: ${(error as Error).message}`);
            return this.fallbackSearch(query);
        }
    }

    /** 获取文档完整内容 */
    async fetch(url: string): Promise<DocContent> {
        try {
            const cached = this.getFromCache(`fetch:${url}`);
            if (cached) return { ...cached, source: 'cache' };

            const headers = this.buildHeaders();
            const response = await firstValueFrom(
                this.httpService
                    .get<{ content: string; title: string }>(`${this.baseUrl}/fetch`, {
                        params: { url },
                        headers,
                    })
                    .pipe(
                        timeout(12000),
                        catchError((err) => {
                            throw new Error(`context7 fetch 失败: ${err.message}`);
                        }),
                    ),
            );

            const doc: DocContent = {
                url,
                title: response.data?.title || url,
                content: response.data?.content || '',
                fetchedAt: new Date().toISOString(),
                source: 'context7',
            };
            this.putToCache(`fetch:${url}`, doc);
            return doc;
        } catch (error) {
            this.logger.warn(`context7 fetch 失败，降级本地知识库: ${(error as Error).message}`);
            return {
                url,
                title: '本地兜底',
                content: this.matchFallback(url) || '当前无法获取该文档，请稍后重试。',
                fetchedAt: new Date().toISOString(),
                source: 'fallback',
            };
        }
    }

    /** 当助手不确定时的入口：先检索，再返回带引用的文档片段 */
    async retrieveForAnswer(query: string): Promise<{
        snippets: string[];
        sources: DocSearchResult[];
        fallback: boolean;
    }> {
        const results = await this.search(query);
        if (results.length === 0) {
            const fallbackContent = this.matchFallback(query) || '';
            return {
                snippets: fallbackContent ? [fallbackContent] : [],
                sources: [],
                fallback: true,
            };
        }
        const snippets: string[] = [];
        for (const r of results.slice(0, 3)) {
            if (r.snippet) snippets.push(r.snippet);
        }
        return { snippets, sources: results, fallback: false };
    }

    private buildHeaders(): Record<string, string> {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (this.apiKey) headers['Authorization'] = `Bearer ${this.apiKey}`;
        return headers;
    }

    private getFromCache(key: string): DocContent | null {
        const entry = this.cache.get(key);
        if (!entry) return null;
        if (Date.now() > entry.expiresAt) {
            this.cache.delete(key);
            return null;
        }
        return entry.content;
    }

    private putToCache(key: string, content: DocContent): void {
        // 简单 LRU：超过 200 条时删除最早的一半
        if (this.cache.size > 200) {
            const keys = Array.from(this.cache.keys());
            for (let i = 0; i < keys.length / 2; i++) this.cache.delete(keys[i]);
        }
        this.cache.set(key, { content, expiresAt: Date.now() + this.cacheTtlMs });
    }

    private fallbackSearch(query: string): DocSearchResult[] {
        const matched: DocSearchResult[] = [];
        for (const [key, content] of Object.entries(this.fallbackKnowledge)) {
            if (query.includes(key.split('.')[0]) || content.includes(query)) {
                matched.push({
                    title: `本地知识 - ${key}`,
                    url: `local://${key}`,
                    snippet: content,
                });
            }
        }
        return matched;
    }

    private matchFallback(query: string): string | null {
        for (const [key, content] of Object.entries(this.fallbackKnowledge)) {
            if (query.toLowerCase().includes(key)) return content;
        }
        return null;
    }

    // ====== Task 25.2: 实时文档检索扩展接口 ======

    /**
     * Task 25.2: 解析库名到 context7 libraryId
     * 调用 `/libs/search` 端点，返回首个匹配库的元信息
     * 端点来源：WebSearch 2026-07-16，[未经外部交叉验证，需实测]
     */
    async resolveLibraryId(libraryName: string): Promise<LibraryMeta | null> {
        try {
            const cacheKey = `lib:${libraryName.toLowerCase()}`;
            const cached = this.libraryCache.get(cacheKey);
            if (cached) return cached;

            const headers = this.buildHeaders();
            const response = await firstValueFrom(
                this.httpService
                    .get<{ data?: Array<{ id: string; name: string; description?: string; version?: string }> }>(
                        `${this.baseUrl}/libs/search`,
                        { params: { libraryName }, headers },
                    )
                    .pipe(
                        timeout(8000),
                        catchError((err) => {
                            throw new Error(`resolveLibraryId 失败: ${err.message}`);
                        }),
                    ),
            );
            const first = response.data?.data?.[0];
            if (!first) return null;
            const meta: LibraryMeta = {
                libraryId: first.id,
                name: first.name,
                description: first.description,
                version: first.version,
            };
            this.libraryCache.set(cacheKey, meta);
            return meta;
        } catch (error) {
            this.logger.warn(`resolveLibraryId 失败: ${(error as Error).message}`);
            return null;
        }
    }

    /**
     * Task 25.2: 按库名 + 查询检索文档上下文
     * 流程：resolveLibraryId → GET /context → 失败降级到本地 search()
     */
    async searchDocs(libraryName: string, query: string): Promise<DocContent> {
        const cacheKey = `docs:${libraryName.toLowerCase()}:${query}`;
        const cached = this.getFromCache(cacheKey);
        if (cached) return { ...cached, source: 'cache' };

        const lib = await this.resolveLibraryId(libraryName);
        if (!lib) {
            // 降级：使用原有 search 接口
            const results = await this.search(query, libraryName);
            const content: DocContent = {
                url: results[0]?.url || '',
                title: results[0]?.title || libraryName,
                content: results.map((r) => r.snippet).join('\n\n'),
                fetchedAt: new Date().toISOString(),
                source: 'fallback',
            };
            return content;
        }

        try {
            const headers = this.buildHeaders();
            const response = await firstValueFrom(
                this.httpService
                    .get<{ content?: string; title?: string; url?: string }>(`${this.baseUrl}/context`, {
                        params: { libraryId: lib.libraryId, query },
                        headers,
                    })
                    .pipe(
                        timeout(12000),
                        catchError((err) => {
                            throw new Error(`searchDocs 失败: ${err.message}`);
                        }),
                    ),
            );
            const doc: DocContent = {
                url: response.data?.url || `context7://${lib.libraryId}`,
                title: response.data?.title || lib.name,
                content: response.data?.content || '',
                fetchedAt: new Date().toISOString(),
                source: 'context7',
            };
            this.putToCache(cacheKey, doc);
            return doc;
        } catch (error) {
            this.logger.warn(`searchDocs 调用失败，降级本地: ${(error as Error).message}`);
            return {
                url: '',
                title: libraryName,
                content: this.matchFallback(query) || '',
                fetchedAt: new Date().toISOString(),
                source: 'fallback',
            };
        }
    }

    /**
     * Task 25.2: 智能判断是否需要触发文档检索
     * 当用户询问库/框架/API 用法时返回 true
     */
    shouldRetrieveForQuery(query: string): boolean {
        // 命中已知库关键词
        const knownLibs = ['react', 'vue', 'angular', 'umi', 'antd', 'nest', 'typeorm', 'koa', 'express', 'tailwind'];
        const lower = query.toLowerCase();
        if (knownLibs.some((lib) => lower.includes(lib))) return true;
        // API 用法信号词
        return /(怎么用|如何使用|api|文档|用法|示例|example|usage|docs?)/i.test(query);
    }
}
