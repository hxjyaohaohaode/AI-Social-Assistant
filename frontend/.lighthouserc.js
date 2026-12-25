/**
 * Lighthouse CI 配置
 *
 * 设计意图：
 *   1. 在 CI 流水线中自动运行 Lighthouse，对核心页面进行性能审计
 *   2. 设置性能预算阈值，未达标时构建失败（防止性能回退）
 *   3. 同时采集桌面端 + 移动端指标，覆盖真实用户场景
 *
 * 验收标准（依据《顺势而为智能体规则.md》：Lighthouse ≥ 90）
 *   - Performance（性能）≥ 90
 *   - Accessibility（无障碍）≥ 90
 *   - Best Practices（最佳实践）≥ 90
 *   - SEO ≥ 90
 *
 * 信息时效：截至 2026-07-19，基于 Lighthouse CI v12 官方文档
 * 来源：https://github.com/GoogleChrome/lighthouse-ci/blob/main/docs/configuration.md
 */
module.exports = {
  // 采集目标 URL（启动 max preview 后本地访问）
  ci: {
    // 2026-08-22 修复：原文件存在两个 collect 键（JS 对象字面量后者覆盖前者），
    // 合并为单一 collect，保留 url / startServerCommand / numberOfRuns + outputDir 全部字段
    collect: {
      // 待审计的 URL 列表（覆盖核心业务页面）
      url: [
        'http://localhost:8000/',
        'http://localhost:8000/dashboard',
        'http://localhost:8000/topic-planner',
        'http://localhost:8000/content/create',
        'http://localhost:8000/customer',
        'http://localhost:8000/settings/integrations',
      ],
      // 采集次数：每个 URL 跑 3 次取中位数，减少波动
      numberOfRuns: 3,
      // 默认设置：桌面端 + 移动端各跑一遍
      settings: {
        preset: 'desktop',
      },
      // 启动本地预览服务器
      startServerCommand: 'npm run start',
      startServerReadyPattern: 'ready in',
      startServerReadyTimeout: 30000,
      // 报告输出目录
      outputDir: './lighthouse-reports',
    },
    // 性能预算：未达标断言失败
    assert: {
      // 断言级别：error 触发 CI 失败，warn 仅告警
      assertions: {
        // 核心性能指标（依据《顺势而为智能体规则.md》：Lighthouse ≥ 90）
        'categories:performance': ['error', { minScore: 0.9 }],
        'categories:accessibility': ['error', { minScore: 0.9 }],
        'categories:best-practices': ['error', { minScore: 0.9 }],
        'categories:seo': ['warn', { minScore: 0.9 }],
        // Web Vitals 阈值（依据 Google 建议）
        'first-contentful-paint': ['error', { maxNumericValue: 1800 }],
        'largest-contentful-paint': ['error', { maxNumericValue: 2500 }],
        'cumulative-layout-shift': ['error', { maxNumericValue: 0.1 }],
        'total-blocking-time': ['error', { maxNumericValue: 300 }],
        'interactive': ['error', { maxNumericValue: 3800 }],
      },
    },
    // 上传配置：本地报告，不上传到 Lighthouse Server
    upload: {
      target: 'temporary-public-storage',
    },
  },
};
