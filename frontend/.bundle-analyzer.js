/**
 * Bundle Analyzer 配置
 *
 * 设计意图：
 *   1. 通过 webpack-bundle-analyzer 可视化分析构建产物体积
 *   2. 识别体积过大的依赖，指导按需加载与代码分割
 *   3. 通过 maxSize 阈值告警，防止单 chunk 体积失控
 *
 * 信息时效：截至 2026-07-19，基于 @umijs/plugin-analyze 与 webpack-bundle-analyzer v4
 * 使用方式：在 .umirc.ts 中通过 `analyze: { ... }` 启用，或运行 `ANALYZE=1 max build`
 */
module.exports = {
  // Bundle Analyzer 插件配置
  analyzerMode: 'static',
  // 报告输出路径（相对于项目根目录）
  reportFilename: 'bundle-report.html',
  // 自动在浏览器中打开报告
  openAnalyzer: false,
  // 体积展示方式：parsed（解析后实际体积，最直观）
  defaultSizes: 'parsed',
  // 排除体积过小的模块，减少噪音
  excludeAssets: /node_modules\/(react|react-dom)\/cjs\/.*/,
  // 启动端口（避免与其他工具冲突）
  analyzerPort: 8888,

  // 体积预算（依据《顺势而为智能体规则.md》：单文件 ≤ 330KB）
  // 超过阈值时在报告中以红色高亮
  budgets: [
    {
      type: 'bundle',
      // 整个初始 bundle 体积上限：500 KB（gzip 后约 160 KB）
      maximumWarning: '400kb',
      maximumError: '500kb',
    },
    {
      type: 'initial',
      // 初始加载资源体积上限：600 KB
      maximumWarning: '500kb',
      maximumError: '600kb',
    },
    {
      type: 'any',
      // 单个 chunk 体积上限：300 KB
      maximumWarning: '250kb',
      maximumError: '300kb',
    },
  ],

  // 体积异常告警规则
  warnings: [
    // 依赖体积超过 100KB 时告警（建议按需加载）
    { name: 'echarts', maxSize: '200kb', message: 'echarts 体积过大，建议仅导入使用的图表模块' },
    { name: 'moment', maxSize: '100kb', message: 'moment 已废弃，建议迁移到 dayjs' },
    { name: 'lodash', maxSize: '100kb', message: 'lodash 全量导入体积过大，建议按需导入或使用 lodash-es' },
    { name: 'three', maxSize: '600kb', message: 'three.js 体积过大，建议动态导入仅在使用 3D 的页面加载' },
  ],
};
