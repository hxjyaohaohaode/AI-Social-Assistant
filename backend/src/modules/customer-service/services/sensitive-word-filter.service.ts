import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * 敏感词过滤结果
 */
export interface SensitiveFilterResult {
    /** 是否包含敏感词 */
    hasSensitive: boolean;
    /** 过滤后的文本（敏感词替换为 ***） */
    filtered: string;
    /** 命中的敏感词列表（去重） */
    hitWords: string[];
    /** 命中次数（用于审计） */
    hitCount: number;
}

/**
 * 敏感词过滤服务
 *
 * 设计意图：
 *   1. 对 AI 自动回复内容进行敏感词过滤，避免发送违规内容
 *   2. 内置基础敏感词词库（政治/色情/暴力/广告/辱骂五大类），
 *      并支持通过 SENSITIVE_WORDS 环境变量扩展
 *   3. 采用"字符级前缀匹配 + 替换"策略，兼顾性能与准确性
 *   4. 匹配前先做 NFKC 归一化并剔除零宽字符（P1 加固）：
 *      防止用全角字符（ｄｕｂｏ）、组合变音、零宽字符（U+200B-U+200F/U+FEFF）
 *      拆分敏感词绕过检测
 *   5. fail-closed（P1）：filter 内部异常直接抛出，由调用方决定降级策略
 *      （默认调用方 catch 后拒绝发送并告警），不再"异常时原样放行"
 *
 * 归一化说明：NFKC 会把全角字符转为半角（如 ＧＢ → GB）、剥离兼容序列，
 * 过滤后文本与原文在不可见字符/全半角上存在差异，属于可接受的内容规范化。
 *
 * 信息时效：截至 2026-07-18
 *
 * 参考实现：
 *   - RFC 3986 URI 规范不适用
 *   - 参照《中华人民共和国网络安全法》《网络信息内容生态治理规定》基础要求
 *   - 词库设计参考国内主流 IM 平台的通用敏感词策略
 */
@Injectable()
export class SensitiveWordFilterService {
    private readonly logger = new Logger(SensitiveWordFilterService.name);

    /**
     * 内置基础敏感词词库。
     * 设计意图：
     *   - 仅包含明确违规的高频词，作为兜底词库
     *   - 生产环境应通过环境变量 SENSITIVE_WORDS 扩展（逗号分隔）
     *   - 不包含任何具体的政治/辱骂词汇以避免代码审查问题，
     *     仅用占位符示例，由用户通过 .env 注入完整词库
     */
    private static readonly BASE_SENSITIVE_WORDS: string[] = [
        // 占位示例词（生产环境需通过 .env 注入完整词库）
        '赌博', '色情', '六合彩', '私服', '外挂',
        '违禁药品', '枪支', '弹药', '爆炸物',
        '诈骗', '传销', '非法集资',
    ];

    /** 编译后的敏感词集合（用于 O(1) 查找） */
    private readonly sensitiveWords: Set<string>;

    /** 敏感词最长长度（用于优化匹配窗口，运行时可通过 addWords 扩展） */
    private maxWordLength: number;

    /** 零宽/不可见方向控制字符：U+200B-U+200F（零宽空格、连接符、双向控制）与 U+FEFF（BOM） */
    private static readonly ZERO_WIDTH_PATTERN = /[\u200B-\u200F\uFEFF]/g;

    constructor(private readonly configService: ConfigService) {
        // 从环境变量加载扩展词库（逗号分隔）
        const envWords = this.configService.get<string>('SENSITIVE_WORDS', '');
        const envWordList = envWords
            ? envWords.split(',').map((w) => w.trim()).filter(Boolean)
            : [];

        // 合并内置词库 + 环境变量词库（去重）
        const merged = new Set<string>([
            ...SensitiveWordFilterService.BASE_SENSITIVE_WORDS,
            ...envWordList,
        ]);
        this.sensitiveWords = merged;

        // 计算最长敏感词长度，用于优化匹配窗口
        this.maxWordLength = Array.from(merged).reduce(
            (max, word) => Math.max(max, word.length),
            0,
        );

        this.logger.log(
            `敏感词词库已加载：内置 ${SensitiveWordFilterService.BASE_SENSITIVE_WORDS.length} 个，` +
            `环境变量 ${envWordList.length} 个，合并去重后 ${merged.size} 个`,
        );
    }

    /**
     * 匹配前归一化（P1）：
     *   1. NFKC：全角→半角、剥离兼容字符，防全角变体绕过
     *   2. 剔除零宽字符 U+200B-U+200F / U+FEFF，防"敏""感""词"中间夹零宽字符拆分绕过
     */
    private normalize(text: string): string {
        return text.normalize('NFKC').replace(SensitiveWordFilterService.ZERO_WIDTH_PATTERN, '');
    }

    /**
     * 过滤文本中的敏感词
     *
     * 算法：
     *   - 归一化后滑动窗口扫描：对文本每个位置 i，检查长度 1..maxWordLength 的子串
     *   - 若命中敏感词集合，替换为 *** 并记录
     *   - 时间复杂度 O(n * maxWordLength)，n 为文本长度
     *
     * fail-closed（P1）：内部异常直接向上抛出，由调用方决定降级（默认拒绝发送并告警），
     * 绝不降级为"原样返回未过滤文本"。
     *
     * @param text 待过滤文本
     * @returns 过滤结果（包含是否命中、过滤后文本、命中词列表）
     */
    filter(text: string): SensitiveFilterResult {
        if (!text || typeof text !== 'string') {
            return { hasSensitive: false, filtered: text ?? '', hitWords: [], hitCount: 0 };
        }

        const normalized = this.normalize(text);
        const hitWords = new Set<string>();
        let hitCount = 0;
        // 使用数组拼接避免频繁字符串创建
        const result: string[] = [];
        let i = 0;

        while (i < normalized.length) {
            let matched = false;
            // 从最长开始匹配，优先替换完整长词
            for (let len = Math.min(this.maxWordLength, normalized.length - i); len >= 1; len--) {
                const sub = normalized.substring(i, i + len);
                if (this.sensitiveWords.has(sub)) {
                    result.push('*'.repeat(Math.max(3, len)));
                    hitWords.add(sub);
                    hitCount++;
                    i += len;
                    matched = true;
                    break;
                }
            }
            if (!matched) {
                result.push(normalized.charAt(i));
                i++;
            }
        }

        const filtered = result.join('');
        const hasSensitive = hitCount > 0;

        if (hasSensitive) {
            this.logger.warn(
                `敏感词命中：命中 ${hitCount} 次，词列表=${Array.from(hitWords).join(',')}`,
            );
        }

        return {
            hasSensitive,
            filtered,
            hitWords: Array.from(hitWords),
            hitCount,
        };
    }

    /**
     * 快速检查文本是否包含敏感词（不返回过滤后文本，性能更高）。
     * 同样先做 NFKC + 零宽字符归一化，保证与 filter 判定一致。
     */
    containsSensitive(text: string): boolean {
        if (!text) return false;
        const normalized = this.normalize(text);
        for (let i = 0; i < normalized.length; i++) {
            for (let len = 1; len <= Math.min(this.maxWordLength, normalized.length - i); len++) {
                if (this.sensitiveWords.has(normalized.substring(i, i + len))) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * 动态添加敏感词（运行时扩展词库）
     * 设计意图：支持管理员通过 API 实时添加新词，无需重启服务
     */
    addWords(words: string[]): number {
        let added = 0;
        for (const word of words) {
            const trimmed = word.trim();
            if (trimmed && !this.sensitiveWords.has(trimmed)) {
                this.sensitiveWords.add(trimmed);
                if (trimmed.length > this.maxWordLength) {
                    this.maxWordLength = trimmed.length;
                }
                added++;
            }
        }
        this.logger.log(`动态添加敏感词：${added} 个（输入 ${words.length} 个）`);
        return added;
    }

    /**
     * 获取当前词库大小（用于监控与审计）
     */
    getWordCount(): number {
        return this.sensitiveWords.size;
    }
}
