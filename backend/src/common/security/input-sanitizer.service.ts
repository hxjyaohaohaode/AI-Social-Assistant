import { Injectable, BadRequestException, Logger } from '@nestjs/common';

/**
 * 输入净化服务（漏洞4 修复）
 *
 * 设计意图：
 *   - 提供 XSS 过滤：移除/转义 <script>、事件处理器、javascript: 协议等危险内容
 *   - 提供 SQL 注入检测：识别 UNION SELECT、DROP TABLE、注释截断等典型攻击模式
 *   - 提供递归对象净化：自动遍历请求体/查询参数，对所有字符串字段应用净化
 *
 * 使用方式：
 *   1. 由 XssSanitizerInterceptor 在全局拦截器层调用，对所有入参字符串自动净化
 *   2. 关键 Service 可手动调用 sanitizeString() 进行二次净化（深度防御）
 *   3. 特殊调用方需要"SQL 注入命中即拒绝"的旧行为时，使用 sanitizeStringStrict()
 *
 * 安全策略说明（2026-08-23 P2 去腐蚀重构）：
 *   - XSS 采用"危险载荷移除"策略：<script>、on* 事件处理器、javascript:/vbscript:
 *     /data:text/html 一律移除
 *   - 普通字符（& < > " '）不再全量 HTML 实体编码——此前对 O'Brien、Tom & Jerry
 *     等正常输入的编码属于数据腐蚀，破坏搜索/比对/展示语义；
 *     存储型 XSS 的正确防线是前端渲染层（CSP + DOMPurify），而非入库前转义
 *   - SQL 注入采用"模式匹配 + 参数化查询"：detectSqlInjection 命中仅告警放行，
 *     真正的防线是 TypeORM 参数化查询；严格模式 sanitizeStringStrict 保留抛错行为
 *   - 不尝试解析 HTML（DOM 解析易被绕过），仅做字符级处理
 *
 * 局限性声明：
 *   - 本服务针对"反射型 XSS"提供基础防护
 *   - 存储型 XSS 的彻底防御需在前端渲染层配合（CSP + DOMPurify）
 *   - 参数化查询是 SQL 注入的根本防御，本服务仅作为补充防线
 *
 * 信息时效：截至 2026-07-19
 */
@Injectable()
export class InputSanitizerService {
    private readonly logger = new Logger(InputSanitizerService.name);

    /**
     * SQL 注入检测正则数组。
     *
     * 设计意图：覆盖 OWASP Top 10 中常见的 SQL 注入模式，每条正则独立判断，
     * 命中任一即视为可疑。正则采用大小写不敏感匹配，并考虑 SQL 注释与空白变体。
     */
    private static readonly SQL_INJECTION_PATTERNS: readonly RegExp[] = [
        // UNION SELECT 联合查询注入（含注释绕过变体）
        /union\s+select/i,
        /union\s+all\s+select/i,
        // 数据定义语句（DROP/ALTER/TRUNCATE/CREATE）
        /\bdrop\s+table\b/i,
        /\balter\s+table\b/i,
        /\btruncate\s+table\b/i,
        /\bcreate\s+table\b/i,
        // 数据操作语句（INSERT/UPDATE/DELETE with always-true conditions）
        /;\s*(insert|update|delete)\s+/i,
        // 注释截断（-- 与 # 是 SQL 行注释，常用于绕过认证查询）
        /--\s*$/m,
        /'\s*--/,
        /'\s*or\s*'?1'?='?1/i,
        /'\s*or\s*1\s*=\s*1/i,
        // 批量执行（分号后跟新语句）
        /;\s*(drop|alter|truncate|create|insert|update|delete|exec|execute)\b/i,
        // 系统函数调用（xp_cmdshell 等）
        /xp_cmdshell/i,
        /sp_executesql/i,
    ];

    /**
     * HTML 危险标签正则（匹配需移除的标签）。
     *
     * 设计意图：识别 <script>、<iframe>、<object>、<embed> 等可执行外部代码的标签，
     * 以及 on* 事件处理器与 javascript: 协议。
     */
    private static readonly DANGEROUS_HTML_PATTERNS: readonly RegExp[] = [
        // <script>...</script>（含属性变体）
        /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
        // <iframe>、<object>、<embed>、<applet> 等嵌入标签
        /<\/?(iframe|object|embed|applet|form|input|button|textarea|select|option)\b[^>]*>/gi,
        // on* 事件处理器（onclick=、onerror=、onload= 等）
        /\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,
        // javascript: 协议（href="javascript:..."）
        /javascript\s*:/gi,
        // vbscript: 协议
        /vbscript\s*:/gi,
        // data: 协议中的 HTML（data:text/html）
        /data\s*:\s*text\/html/gi,
    ];

    /**
     * 净化字符串：仅移除 XSS 危险载荷，不做全量实体编码（2026-08-23 P2 去腐蚀）。
     *
     * 处理顺序：
     *   1. 移除危险标签与事件处理器
     *   2. SQL 注入模式检测：命中仅 logger.warn 并放行——
     *      真正的防线是 TypeORM 参数化查询，此前"命中即 400"会误伤
     *      O'Brien、含 -- 的正常文本等合法输入
     *   3. （已删除）HTML 实体编码步骤：& < > " ' 不再被转义，避免数据腐蚀
     *
     * @param value 原始字符串
     * @param detectSql 是否启用 SQL 注入检测告警（默认开启）
     * @returns 净化后的字符串（危险载荷已移除，普通字符原样保留）
     */
    sanitizeString(value: string, detectSql = true): string {
        if (typeof value !== 'string' || value.length === 0) {
            return value;
        }

        let sanitized = value;

        // 步骤1：移除危险 HTML 标签与事件处理器
        for (const pattern of InputSanitizerService.DANGEROUS_HTML_PATTERNS) {
            sanitized = sanitized.replace(pattern, '');
        }

        // 步骤2：SQL 注入检测——仅告警放行（参数化查询才是根本防御）
        if (detectSql && this.detectSqlInjection(sanitized)) {
            this.logger.warn(
                `输入命中 SQL 注入特征（已放行，依赖参数化查询防御）: ${sanitized.substring(0, 100)}`,
            );
        }

        return sanitized;
    }

    /**
     * 严格模式净化：与 sanitizeString 相同的危险载荷移除，
     * 但 SQL 注入模式命中时抛出 BadRequestException 拒绝请求。
     *
     * 适用场景：拼接动态 SQL / 调用外部命令等确实无法参数化的特殊调用方，
     * 需要在入口处显式拒绝可疑输入时使用。普通业务入口请使用 sanitizeString()。
     *
     * @param value 原始字符串
     * @param detectSql 是否启用 SQL 注入拒绝（默认开启）
     * @returns 净化后的安全字符串
     * @throws BadRequestException 当检测到 SQL 注入模式时
     */
    sanitizeStringStrict(value: string, detectSql = true): string {
        if (typeof value !== 'string' || value.length === 0) {
            return value;
        }

        let sanitized = value;
        for (const pattern of InputSanitizerService.DANGEROUS_HTML_PATTERNS) {
            sanitized = sanitized.replace(pattern, '');
        }

        if (detectSql && this.detectSqlInjection(sanitized)) {
            this.logger.warn(`[strict] 检测到 SQL 注入尝试: ${sanitized.substring(0, 100)}`);
            throw new BadRequestException('输入包含可疑的 SQL 注入模式，已被拦截');
        }

        return sanitized;
    }

    /**
     * SQL 注入检测：检查字符串是否包含典型注入模式。
     *
     * 设计意图：仅检测，不修改。调用方根据返回值决定是否拒绝请求。
     * 注意：正常业务文本可能偶尔包含 "union select" 等词组，需结合上下文判断。
     *       此处采用宽松匹配（宁可误报不可漏报），由调用方决定处理策略。
     *
     * @param value 待检测字符串
     * @returns true 表示检测到注入模式
     */
    detectSqlInjection(value: string): boolean {
        if (typeof value !== 'string' || value.length === 0) {
            return false;
        }
        return InputSanitizerService.SQL_INJECTION_PATTERNS.some((pattern) => pattern.test(value));
    }

    /**
     * 递归净化对象：遍历对象的所有字符串字段，应用 sanitizeString。
     *
     * 处理范围：
     *   - 普通对象（plain object）：递归遍历所有属性
     *   - 数组：遍历所有元素
     *   - 字符串：调用 sanitizeString
     *   - 其他类型：原样返回
     *
     * 设计意图：在拦截器层统一净化请求体/查询参数，避免每个 DTO 单独处理。
     *
     * @param obj 待净化对象
     * @param detectSql 是否启用 SQL 注入检测
     * @param skipFields 跳过净化的字段名集合（如 password、content 等不应被编码的字段）
     * @returns 净化后的新对象（不修改原对象）
     */
    sanitizeObject<T>(obj: T, detectSql = true, skipFields?: ReadonlySet<string>): T {
        if (obj === null || obj === undefined) {
            return obj;
        }

        if (typeof obj === 'string') {
            return this.sanitizeString(obj, detectSql) as unknown as T;
        }

        if (Array.isArray(obj)) {
            return obj.map((item) => this.sanitizeObject(item, detectSql, skipFields)) as unknown as T;
        }

        if (typeof obj === 'object') {
            const result: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
                // 跳过敏感字段（密码/富文本等），原样保留
                if (skipFields && skipFields.has(key)) {
                    result[key] = value;
                } else {
                    result[key] = this.sanitizeObject(value, detectSql, skipFields);
                }
            }
            return result as unknown as T;
        }

        return obj;
    }

    /**
     * 原地递归净化对象：与 sanitizeObject 完全相同的净化语义，
     * 但直接在传入对象上逐键赋值，不替换容器对象引用。
     *
     * 设计意图（2026-08-22 修复）：
     *   Express 5（NestJS 11 默认）中 req.query 为 getter-only 属性，
     *   拦截器若执行 request.query = newObj 将抛出
     *   "Cannot set property query of #<IncomingMessage> which has only a getter"，
     *   导致所有请求 500。原地变异对 body/query/params 三种容器统一安全：
     *   ValidationPipe 与 Controller 随后读取到的即是已净化的同一对象。
     *
     * 键映射保证：sanitizeObject 为 1:1 映射（不新增/删除键），
     * 因此逐键回写即可完整覆盖原语义。
     *
     * @param obj 待净化的容器对象（将被原地修改）
     * @param detectSql 是否启用 SQL 注入检测
     * @param skipFields 跳过净化的字段名集合
     */
    sanitizeObjectInPlace<T extends object>(obj: T, detectSql = true, skipFields?: ReadonlySet<string>): void {
        const record = obj as unknown as Record<string, unknown>;
        for (const key of Object.keys(record)) {
            const value = record[key];
            // 跳过敏感字段（密码/富文本等），原样保留
            if (skipFields && skipFields.has(key)) {
                continue;
            }
            if (typeof value === 'string') {
                record[key] = this.sanitizeString(value, detectSql);
            } else if (Array.isArray(value)) {
                this.sanitizeArrayInPlace(value, detectSql, skipFields);
            } else if (value !== null && typeof value === 'object') {
                this.sanitizeObjectInPlace(value as object, detectSql, skipFields);
            }
        }
    }

    /** 数组原地净化：元素逐个替换，保持数组引用不变 */
    private sanitizeArrayInPlace(arr: unknown[], detectSql: boolean, skipFields?: ReadonlySet<string>): void {
        for (let i = 0; i < arr.length; i++) {
            const item = arr[i];
            if (typeof item === 'string') {
                arr[i] = this.sanitizeString(item, detectSql);
            } else if (Array.isArray(item)) {
                this.sanitizeArrayInPlace(item, detectSql, skipFields);
            } else if (item !== null && typeof item === 'object') {
                this.sanitizeObjectInPlace(item as object, detectSql, skipFields);
            }
        }
    }

    /**
     * HTML 实体编码：将 < > & " ' 转换为对应的实体引用。
     *
     * 2026-08-23 P2 起不再被 sanitizeString 默认路径调用（避免数据腐蚀），
     * 保留供确需 HTML 上下文转义的特殊调用方（如服务端拼邮件模板）显式使用。
     */
    encodeHtmlEntities(value: string): string {
        return value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#x27;');
    }
}
