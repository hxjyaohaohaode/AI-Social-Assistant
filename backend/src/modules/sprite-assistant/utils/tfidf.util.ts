/**
 * TF-IDF 工具与余弦相似度计算
 *
 * 设计意图：
 * - 不依赖外部向量数据库，纯 TypeScript 实现
 * - 简单分词：英文按空格 + 标点切分，中文按字符 + 关键词词典切分
 * - embedding 字段持久化为稀疏表示（token -> 权重），降低存储成本
 */

/** 中文停用词（高频虚词，对相似度贡献低） */
const STOP_WORDS_ZH = new Set([
    '的', '了', '是', '在', '我', '有', '和', '就', '不', '人', '都', '一', '上', '也', '很',
    '到', '说', '要', '去', '你', '会', '着', '没有', '看', '好', '自己', '这', '那', '与',
]);

/** 英文停用词 */
const STOP_WORDS_EN = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'to', 'of', 'in', 'on', 'for', 'with', 'and', 'or', 'not', 'this', 'that',
]);

/**
 * 分词：混合中英文文本切分为 token 数组
 * 策略：英文按非字母数字字符切分，中文按 2-gram 滑窗（兼顾无词典场景下的覆盖度）
 */
export function tokenize(text: string): string[] {
    if (!text) return [];
    const lower = text.toLowerCase();
    const tokens: string[] = [];

    // 英文 / 数字 token：匹配 [a-z0-9]+
    const englishMatches = lower.match(/[a-z0-9]+/g) || [];
    for (const tok of englishMatches) {
        if (tok.length > 1 && !STOP_WORDS_EN.has(tok)) {
            tokens.push(tok);
        }
    }

    // 中文 2-gram：连续中文字符区间内做滑窗
    const chineseSegments = lower.match(/[\u4e00-\u9fa5]+/g) || [];
    for (const seg of chineseSegments) {
        if (seg.length === 1) {
            if (!STOP_WORDS_ZH.has(seg)) tokens.push(seg);
            continue;
        }
        for (let i = 0; i < seg.length - 1; i++) {
            const bigram = seg.substring(i, i + 2);
            // 过滤首字为停用词的 bigram（粗粒度降噪）
            if (!STOP_WORDS_ZH.has(bigram[0])) {
                tokens.push(bigram);
            }
        }
    }

    return tokens;
}

/** 计算 TF（词频）映射 */
export function termFrequency(tokens: string[]): Record<string, number> {
    const tf: Record<string, number> = {};
    for (const tok of tokens) {
        tf[tok] = (tf[tok] || 0) + 1;
    }
    const len = tokens.length || 1;
    for (const k of Object.keys(tf)) {
        tf[k] = tf[k] / len;
    }
    return tf;
}

/** 基于文档集合的 IDF 计算（输入为每篇文档的 token 列表） */
export function inverseDocumentFrequency(
    docsTokens: string[][],
): Record<string, number> {
    const df: Record<string, number> = {};
    const N = docsTokens.length || 1;
    for (const tokens of docsTokens) {
        const unique = new Set(tokens);
        for (const tok of unique) {
            df[tok] = (df[tok] || 0) + 1;
        }
    }
    const idf: Record<string, number> = {};
    for (const [tok, count] of Object.entries(df)) {
        // +1 平滑，避免除零与极端权重
        idf[tok] = Math.log((N + 1) / (count + 1)) + 1;
    }
    return idf;
}

/** 给定单篇文档的 TF 与全局 IDF，生成 TF-IDF 稀疏向量 */
export function tfidfVector(
    tf: Record<string, number>,
    idf: Record<string, number>,
): Record<string, number> {
    const vec: Record<string, number> = {};
    for (const [tok, freq] of Object.entries(tf)) {
        vec[tok] = freq * (idf[tok] || 1);
    }
    return vec;
}

/** 余弦相似度（稀疏向量表示） */
export function cosineSimilarity(
    a: Record<string, number>,
    b: Record<string, number>,
): number {
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (const [k, v] of Object.entries(a)) {
        normA += v * v;
        if (k in b) dot += v * b[k];
    }
    for (const [, v] of Object.entries(b)) {
        normB += v * v;
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
