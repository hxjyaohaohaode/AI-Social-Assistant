import { Injectable, Logger } from '@nestjs/common';
import { tokenize, termFrequency, inverseDocumentFrequency, tfidfVector, cosineSimilarity } from '../utils/tfidf.util';

/**
 * GraphRAG 知识图谱服务
 *
 * 设计理念（参考 GraphRAG 项目）：
 * - 构建系统功能知识图谱：节点（功能 / 实体 / 流程 / 数据对象）+ 边（调用 / 依赖 / 包含 / 前置）
 * - 提供 graph.query 按关系查询关联节点
 * - 提供 graph.search 语义检索（基于 TF-IDF 的节点匹配）
 * - 存储：内存图结构（启动时初始化）+ 简单 JSON 序列化（可后续落 PostgreSQL）
 *
 * 局限性声明：当前为内存图，单进程有效；若多实例部署需替换为持久化图存储。
 */
export type GraphNodeType = 'system_function' | 'business_entity' | 'operation_flow' | 'data_object';
export type GraphEdgeType = 'calls' | 'depends_on' | 'contains' | 'precondition';

export interface GraphNode {
    id: string;
    type: GraphNodeType;
    label: string;
    description: string;
    attributes?: Record<string, unknown>;
    embedding?: Record<string, number>;
}

export interface GraphEdge {
    from: string;
    to: string;
    type: GraphEdgeType;
    weight?: number;
}

export interface GraphQueryResult {
    nodes: GraphNode[];
    edges: GraphEdge[];
    paths: string[][];
}

interface GraphData {
    nodes: Map<string, GraphNode>;
    edges: GraphEdge[];
}

@Injectable()
export class GraphRagService {
    private readonly logger = new Logger(GraphRagService.name);
    private readonly graph: GraphData = { nodes: new Map(), edges: [] };

    constructor() {
        this.seedSystemGraph();
    }

    /**
     * 按 (startNode, relationship, endNode) 查询关联节点
     * 任一参数可为 undefined 表示通配；返回匹配的子图与所有路径
     */
    async query(
        startNode?: string,
        relationship?: GraphEdgeType,
        endNode?: string,
    ): Promise<GraphQueryResult> {
        try {
            const matchedEdges = this.graph.edges.filter((e) => {
                if (startNode && e.from !== startNode) return false;
                if (relationship && e.type !== relationship) return false;
                if (endNode && e.to !== endNode) return false;
                return true;
            });
            const nodeIds = new Set<string>();
            for (const e of matchedEdges) {
                nodeIds.add(e.from);
                nodeIds.add(e.to);
            }
            // 包含起点本身
            if (startNode) nodeIds.add(startNode);
            if (endNode) nodeIds.add(endNode);

            const nodes = Array.from(nodeIds)
                .map((id) => this.graph.nodes.get(id))
                .filter((n): n is GraphNode => !!n);

            const paths = this.findAllPaths(startNode, endNode, relationship, 5);
            return { nodes, edges: matchedEdges, paths };
        } catch (error) {
            this.logger.error(`图谱查询失败: ${(error as Error).message}`);
            return { nodes: [], edges: [], paths: [] };
        }
    }

    /** 语义检索：基于 TF-IDF 余弦相似度匹配节点 */
    async search(query: string, topK = 5): Promise<GraphNode[]> {
        try {
            const nodes = Array.from(this.graph.nodes.values());
            if (nodes.length === 0) return [];
            const idf = inverseDocumentFrequency(
                nodes.map((n) => tokenize(`${n.label} ${n.description}`)),
            );
            const queryVec = tfidfVector(termFrequency(tokenize(query)), idf);
            return nodes
                .map((n) => ({
                    node: n,
                    score: cosineSimilarity(queryVec, n.embedding || {}),
                }))
                .filter((x) => x.score > 0.03)
                .sort((a, b) => b.score - a.score)
                .slice(0, topK)
                .map((x) => x.node);
        } catch (error) {
            this.logger.warn(`图谱语义检索失败: ${(error as Error).message}`);
            return [];
        }
    }

    /** 当用户问"怎么发布视频"时，返回完整流程节点序列 */
    async getOperationFlow(intent: string): Promise<GraphNode[]> {
        const startNodes = await this.search(intent, 3);
        if (startNodes.length === 0) return [];
        const result: GraphNode[] = [];
        const visited = new Set<string>();
        const queue: string[] = startNodes.map((n) => n.id);
        while (queue.length > 0) {
            const id = queue.shift()!;
            if (visited.has(id)) continue;
            visited.add(id);
            const node = this.graph.nodes.get(id);
            if (node) result.push(node);
            // 沿 contains / precondition / calls 边扩展
            for (const edge of this.graph.edges) {
                if (edge.from === id && !visited.has(edge.to)) {
                    if (edge.type === 'contains' || edge.type === 'precondition' || edge.type === 'calls') {
                        queue.push(edge.to);
                    }
                }
            }
        }
        return result;
    }

    /**
     * Task 25.3: 综合知识查询（语义检索 + 关系扩展）
     * 设计意图：先按语义匹配起点节点，再沿关系边扩展关联节点，
     * 返回子图与路径，供助手回答"X 是什么 / 怎么用 / 依赖什么"等问题。
     */
    async queryKnowledge(query: string, topK = 5): Promise<GraphQueryResult> {
        const seeds = await this.search(query, topK);
        if (seeds.length === 0) return { nodes: [], edges: [], paths: [] };
        const seedIds = seeds.map((n) => n.id);
        // 收集 seed 周围 1 跳的边与节点
        const relatedEdges = this.graph.edges.filter(
            (e) => seedIds.includes(e.from) || seedIds.includes(e.to),
        );
        const nodeIds = new Set<string>(seedIds);
        for (const e of relatedEdges) {
            nodeIds.add(e.from);
            nodeIds.add(e.to);
        }
        const nodes = Array.from(nodeIds)
            .map((id) => this.graph.nodes.get(id))
            .filter((n): n is GraphNode => !!n);
        const paths = this.findAllPaths(seeds[0].id, undefined, undefined, 3);
        return { nodes, edges: relatedEdges, paths };
    }

    /**
     * Task 25.3: 获取指定节点的关联节点（按深度扩展）
     * 默认深度 1（直接相邻），可递归扩展
     */
    async getRelatedNodes(nodeId: string, depth = 1): Promise<GraphNode[]> {
        const result: GraphNode[] = [];
        const visited = new Set<string>([nodeId]);
        let frontier: string[] = [nodeId];
        for (let d = 0; d < depth; d++) {
            const next: string[] = [];
            for (const id of frontier) {
                for (const edge of this.graph.edges) {
                    const neighbor = edge.from === id ? edge.to : edge.to === id ? edge.from : null;
                    if (neighbor && !visited.has(neighbor)) {
                        visited.add(neighbor);
                        next.push(neighbor);
                        const node = this.graph.nodes.get(neighbor);
                        if (node) result.push(node);
                    }
                }
            }
            frontier = next;
            if (frontier.length === 0) break;
        }
        return result;
    }

    /** 添加节点（同步计算 embedding） */
    addNode(node: Omit<GraphNode, 'embedding'>): void {
        const tokens = tokenize(`${node.label} ${node.description}`);
        const idf = inverseDocumentFrequency([tokens]);
        this.graph.nodes.set(node.id, {
            ...node,
            embedding: tfidfVector(termFrequency(tokens), idf),
        });
    }

    addEdge(edge: GraphEdge): void {
        this.graph.edges.push(edge);
    }

    /** 获取全图（调试 / 可视化用） */
    getFullGraph(): { nodes: GraphNode[]; edges: GraphEdge[] } {
        return {
            nodes: Array.from(this.graph.nodes.values()),
            edges: this.graph.edges,
        };
    }

    private findAllPaths(
        start: string | undefined,
        end: string | undefined,
        rel: GraphEdgeType | undefined,
        maxDepth: number,
    ): string[][] {
        if (!start) return [];
        const results: string[][] = [];
        const dfs = (current: string, path: string[], depth: number): void => {
            if (depth > maxDepth) return;
            if (end && current === end && path.length > 1) {
                results.push([...path]);
                return;
            }
            for (const edge of this.graph.edges) {
                if (edge.from !== current) continue;
                if (rel && edge.type !== rel) continue;
                if (path.includes(edge.to)) continue;
                dfs(edge.to, [...path, edge.to], depth + 1);
                if (!end && path.length > 0) {
                    results.push([...path, edge.to]);
                }
            }
        };
        dfs(start, [start], 0);
        return results.slice(0, 20);
    }

    /**
     * 初始化系统功能知识图谱（基于本项目实际模块结构）
     * 设计意图：让助手能回答"怎么发布视频""如何创建采集任务"等业务流程问题
     */
    private seedSystemGraph(): void {
        // 节点
        const seed: Array<{ id: string; type: GraphNodeType; label: string; description: string }> = [
            { id: 'fn.publish_video', type: 'system_function', label: '发布视频', description: '将内容发布到抖音 / 小红书 / 视频号等平台' },
            { id: 'fn.collect_data', type: 'system_function', label: '数据采集', description: '从平台采集热门内容 / 评论 / 趋势数据' },
            { id: 'fn.generate_video', type: 'system_function', label: 'AI 视频生成', description: '通过 AI 生成视频（文生视频 / 图生视频）' },
            { id: 'fn.generate_copy', type: 'system_function', label: 'AI 文案生成', description: '通过 AI 生成营销文案' },
            { id: 'fn.matrix_manage', type: 'system_function', label: '账号矩阵管理', description: '管理多平台账号矩阵、分组、监控' },
            { id: 'flow.publish_pipeline', type: 'operation_flow', label: '发布流程', description: '内容创作 → 审核 → 发布 → 数据回采' },
            { id: 'flow.video_pipeline', type: 'operation_flow', label: '视频生产流程', description: '文案 → 分镜 → TTS → 图片 → 视频合成' },
            { id: 'entity.content', type: 'business_entity', label: '内容实体', description: '系统中的内容对象，含文案 / 媒体 / 元数据' },
            { id: 'entity.account', type: 'business_entity', label: '账号实体', description: '平台账号对象，含授权 / 状态 / 分组' },
            { id: 'entity.asset', type: 'business_entity', label: '素材实体', description: '图片 / 视频 / 音频素材对象' },
            { id: 'data.task', type: 'data_object', label: '任务数据', description: '异步任务记录（含状态 / 输入 / 输出）' },
            { id: 'data.analytics', type: 'data_object', label: '分析数据', description: '采集与分析结果数据' },
        ];
        for (const n of seed) this.addNode(n);

        // 边
        const edges: Array<[string, GraphEdgeType, string]> = [
            ['fn.publish_video', 'contains', 'flow.publish_pipeline'],
            ['fn.generate_video', 'contains', 'flow.video_pipeline'],
            ['fn.publish_video', 'calls', 'fn.collect_data'],
            ['flow.publish_pipeline', 'precondition', 'entity.content'],
            ['flow.publish_pipeline', 'precondition', 'entity.account'],
            ['flow.video_pipeline', 'contains', 'fn.generate_copy'],
            ['flow.video_pipeline', 'contains', 'fn.generate_video'],
            ['flow.video_pipeline', 'precondition', 'entity.asset'],
            ['fn.collect_data', 'depends_on', 'entity.account'],
            ['fn.collect_data', 'calls', 'data.analytics'],
            ['fn.generate_video', 'calls', 'data.task'],
            ['fn.matrix_manage', 'depends_on', 'entity.account'],
            ['fn.publish_video', 'depends_on', 'entity.account'],
        ];
        for (const [from, type, to] of edges) this.addEdge({ from, to, type, weight: 1 });
        this.seedMenuData();
    }

    /**
     * Task 25.3: 基于侧边栏 menuData 预填充节点
     * 数据来源：frontend/src/layouts/components/sidebar/menuData.ts（7 一级分组 + 30+ 子项）
     * 设计意图：让助手能回答"系统有哪些功能""去哪里做 X"等导航类问题
     */
    private seedMenuData(): void {
        // 精简的菜单结构（与前端 menuData.ts 对齐，2026-07-15）
        const menu: Array<{ group: string; label: string; items: Array<{ path: string; label: string }> }> = [
            { group: 'topic-planner', label: '选题策划', items: [{ path: '/topic-planner', label: '选题规划' }, { path: '/dashboard/closed-loop', label: '闭环分析' }] },
            { group: 'ai-studio', label: 'AI创作', items: [{ path: '/content/create', label: '内容创建' }, { path: '/ai-studio/copywriting', label: '文案生成' }, { path: '/ai-studio/image', label: '图片生成' }, { path: '/ai-studio/video', label: '视频生成' }, { path: '/ai-studio/mixcut', label: '智能混剪' }] },
            { group: 'acquisition', label: '获客引擎', items: [{ path: '/leads/inbox', label: '线索收件箱' }, { path: '/leads/scoring', label: '线索评分' }, { path: '/customer-service', label: '智能客服' }, { path: '/customer-followup', label: '客户跟进' }] },
            { group: 'matrix', label: '矩阵管理', items: [{ path: '/matrix/groups', label: '账号分组' }, { path: '/matrix/accounts', label: '账号管理' }, { path: '/matrix/publish', label: '内容发布' }, { path: '/review', label: '审核中心' }, { path: '/collection/tasks', label: '采集任务' }] },
            { group: 'reports', label: '数据中心', items: [{ path: '/dashboard', label: '总览看板' }, { path: '/reports/overview', label: '数据概览' }, { path: '/reports/weekly', label: '周报' }] },
            { group: 'assets', label: '素材资产', items: [{ path: '/assets/videos', label: '视频素材' }, { path: '/assets/images', label: '图片素材' }] },
            { group: 'settings', label: '设置', items: [{ path: '/settings/api-keys', label: 'API Key管理' }, { path: '/settings/model-config', label: '模型配置中心' }, { path: '/settings/platform', label: '平台配置' }] },
        ];
        for (const g of menu) {
            const groupId = `menu.${g.group}`;
            this.addNode({ id: groupId, type: 'system_function', label: g.label, description: `${g.label} 分组，包含 ${g.items.length} 个子功能` });
            for (const item of g.items) {
                const itemId = `menu.${g.group}.${item.path}`;
                this.addNode({ id: itemId, type: 'system_function', label: item.label, description: `${g.label} → ${item.label}，路径 ${item.path}`, attributes: { path: item.path } });
                this.addEdge({ from: groupId, to: itemId, type: 'contains', weight: 1 });
            }
        }
    }
}
