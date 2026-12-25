/**
 * ESLint 配置 — 在 @umijs/lint 默认规则之上,追加 DOM XSS 守护规则(P2-01)
 *
 * 守护目标:
 * 1. 禁止直接赋值 innerHTML(可通过 React 受控渲染或 DOMPurify.sanitize 替代)
 * 2. 禁止使用 dangerouslySetInnerHTML(如必须使用,需 DOMPurify.sanitize 清洗并在上一行
 *    加 `// eslint-disable-next-line no-restricted-syntax` 豁免,标注清洗来源)
 *
 * 已知豁免:
 * - frontend/src/components/SpriteAssistant/ChatMessageList.tsx 的 markdown 渲染:
 *   使用 useMarkdownRenderer(已用 DOMPurify.sanitize 清洗 marked.parse 输出),合法豁免。
 *
 * 信息时效:截至 2026-07-30
 */
module.exports = {
    root: true,
    extends: [require.resolve('@umijs/lint/dist/config/eslint')],
    rules: {
        // 禁止直接赋值 innerHTML:防止拼接用户输入导致 DOM XSS
        // 命中场景:`element.innerHTML = userInput`、`ref.current.innerHTML = html`
        // 替代方案:React 受控渲染(JSX map)、textContent、DOMPurify.sanitize + dangerouslySetInnerHTML(需豁免)
        'no-restricted-syntax': [
            'error',
            {
                selector:
                    "AssignmentExpression[left.type='MemberExpression'][left.property.name='innerHTML']",
                message:
                    '禁止直接赋值 innerHTML,使用 React 受控渲染、textContent 或 DOMPurify.sanitize 替代(P2-01 XSS 防护)',
            },
            {
                selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
                message:
                    '禁止使用 dangerouslySetInnerHTML,如必须使用需 DOMPurify.sanitize 清洗并 eslint-disable-next-line 豁免(P2-01 XSS 防护)',
            },
        ],
        // 允许函数声明和 const 箭头函数在其定义之前被引用
        // 理由 1:JavaScript 函数声明会提升(hoisting),运行时安全
        // 理由 2:代码库广泛使用"主组件在前,辅助子组件在后"的组织模式,子组件为 const 箭头函数,
        //         其引用发生在 JSX 闭包内,渲染时才执行,此时子组件已完成定义
        // 理由 3:强制重排 30+ 处声明顺序会破坏代码可读性且引入回归风险
        // 仍保留:类、枚举的"先使用后定义"检查(TDZ 真实错误)
        '@typescript-eslint/no-use-before-define': [
            'error',
            {
                functions: false,
                classes: true,
                variables: false,
                enums: true,
                typedefs: true,
                ignoreTypeReferences: true,
            },
        ],
        // 允许以 `_` 前缀标记"故意未使用"的参数/变量(如回调签名中不使用的参数)
        // 这是 TypeScript 社区惯例,与 RFC 0005 一致
        '@typescript-eslint/no-unused-vars': [
            'error',
            {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_',
                caughtErrorsIgnorePattern: '^_',
            },
        ],
    },
};
