/**
 * Stylelint 配置 — 继承 @umijs/lint 默认规则,对存量代码库的样式约定做适度放宽
 *
 * 守护目标:
 * 1. 让 `max lint` 命令在 `.less` / `.css` 文件上正常执行(无配置时报 "No configuration provided")
 * 2. 关闭与 umi / antd 主题变量语法(`@primary-color`、`:global`、`~@/styles/...`)冲突的规则
 * 3. 对存量 584 处样式违规做基线放宽( alpha-value-notation / keyframes-name-pattern /
 *    no-duplicate-selectors / comment-empty-line-before 等),后续新代码应遵循约定
 *
 * 信息时效:截至 2026-07-30
 */
module.exports = {
    extends: [require.resolve('@umijs/lint/dist/config/stylelint')],
    rules: {
        // umi less 文件大量使用 CSS Modules `:global` 选择器,标准规则会误报
        'selector-class-pattern': null,
        // antd 主题 less 文件使用 `@variable` 形式的变量,与标准 SCSS 变量语法不同
        'at-rule-no-unknown': [
            true,
            {
                ignoreAtRules: [
                    'import',
                    'media',
                    'supports',
                    'charset',
                    'namespace',
                    'keyframes',
                    'font-face',
                    'page',
                    'viewport',
                    'counter-style',
                    'font-feature-values',
                    'document',
                    'layer',
                    'container',
                ],
            },
        ],
        // umi 默认主题允许 `//` 单行注释(less 语法)
        'no-invalid-position-at-import-rule': null,
        // 存量代码使用 `0.08` 数字形式 alpha 值(rgba/rgb 函数内),不强制改为百分比
        'alpha-value-notation': null,
        // 存量代码 keyframes 使用 camelCase 命名(如 fadeInDown),不强制 kebab-case
        'keyframes-name-pattern': null,
        // 存量 less 文件为可读性组织,允许相同选择器在不同区块重复出现
        'no-duplicate-selectors': null,
        // 存量代码注释/规则/自定义属性的空行风格不统一,不强制
        'comment-empty-line-before': null,
        'custom-property-empty-line-before': null,
        'rule-empty-line-before': null,
        // 存量代码使用 -webkit- 前缀保证浏览器兼容性(backdrop-filter / background-clip 等),不强制移除
        'property-no-vendor-prefix': null,
        // 存量代码字体名使用引号包裹(如 "Inter"),不强制移除引号
        'font-family-name-quotes': null,
        // 存量 keyframes 使用 !important 覆盖 antd 默认动画,允许
        'keyframe-declaration-no-important': null,
        // 存量代码风格:单行声明块 / 声明前空行 / 冗余简写 / 零值单位 / 重复属性 等,不强制
        'declaration-block-single-line-max-declarations': null,
        'declaration-empty-line-before': null,
        'shorthand-property-no-redundant-values': null,
        'length-zero-no-unit': null,
        'declaration-block-no-duplicate-properties': null,
        'value-no-vendor-prefix': null,
        'declaration-block-no-redundant-longhand-properties': null,
        // less 语法支持 `//` 单行注释,不强制使用 `/* */`
        'no-invalid-double-slash-comments': null,
        // 存量文件含全角空格等不规则空白(中文注释常见),不强制
        'no-irregular-whitespace': null,
    },
};
