import { defineConfig } from 'vitest/config';
import path from 'node:path';

/**
 * Vitest 配置（Task 6.1.2 前端测试基建）
 *
 * 设计决策：
 * 1. 独立 vitest.config.ts（不触碰 UmiJS/max 构建链）——测试环境与构建环境解耦，
 *    `npm run build` / `npm run dev` 完全不受影响
 * 2. environment: 'jsdom' 支持 @testing-library/react 组件渲染；
 *    纯函数测试与组件测试共用一个环境（避免多项目配置的维护成本）
 * 3. alias '@' 与 tsconfig.json paths 保持一致（@/* → src/*）
 * 4. CSS/Less 导入按 vitest 默认降级为空对象（css: false），保证组件冒烟不因样式而挂
 * 5. setupFiles 引入 @testing-library/jest-dom（vitest 入口）与测试全局 setup
 */
export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    css: false,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});