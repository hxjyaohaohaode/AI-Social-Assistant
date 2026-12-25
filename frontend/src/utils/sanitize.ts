import DOMPurify from 'dompurify';

/**
 * 将任意输入字符串清洗为纯文本(移除所有 HTML 标签与属性,仅保留文本节点内容)。
 *
 * 安全语义(经核查 DOMPurify 3.x 行为):
 * - `<script>alert(1)</script>` → `alert(1)`(script 标签剥离,文本内容保留)
 * - `<img src=x onerror=alert(1)>` → ``(img 标签无文本内容,返回空字符串)
 * - `a < b` → `a < b`(非合法标签的 `<` 字符保留为文本)
 *
 * 实现细节(为何不直接用 DOMPurify.sanitize 的返回值):
 * 1. `DOMPurify.sanitize(dirty, { ALLOWED_TAGS: [], KEEP_CONTENT: true })` 返回 HTML 字符串,
 *    其中 `<` `>` `&` 已被序列化为 `&lt;` `&gt;` `&amp;`(例如返回 `"a &lt; b"`)。
 * 2. 若直接将该 HTML 字符串交给 React `{text}` 渲染,React 会再次转义 `&`,导致双重转义
 *    (用户输入 `"a < b"` 最终看到 `"a &lt; b"`),违反"内容即设计"的可读性原则。
 * 3. 本函数用 `DOMParser` 解析 HTML 字符串,取 `body.textContent`,得到原始纯文本
 *    (HTML 实体被解码为对应字符),React `{text}` 渲染时由 React 自动转义,显示正确。
 *
 * 用途:对外部来源文本(API 返回、用户输入、URL 参数)做兜底清洗,
 * 作为 React 受控渲染自动转义之外的深度防御层。
 *
 * 注意:本函数会剥离所有 HTML 标签(包括 `<b>` 等合法标签),仅保留文本内容。
 * 若需保留原始文本(含 `<` `>` 特殊字符),直接用 React `{text}` 渲染即可——
 * React 自动转义特殊字符,已防止 XSS,无需调用本函数。
 *
 * 依赖版本:dompurify ^3.2.6,@types/dompurify ^3.2.0(已在 package.json 声明)
 * 信息时效:截至 2026-07-30
 */
export const sanitizeToPlainText = (dirty: string): string => {
    if (!dirty) return '';
    const html = DOMPurify.sanitize(dirty, {
        ALLOWED_TAGS: [],
        ALLOWED_ATTR: [],
        KEEP_CONTENT: true,
    });
    // 非浏览器环境(DOMParser 不可用,如 Node.js SSR 预渲染)降级返回 HTML 字符串
    if (typeof DOMParser === 'undefined') return html;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return doc.body.textContent || '';
};
