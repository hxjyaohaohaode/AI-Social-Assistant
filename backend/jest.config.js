/**
 * Jest 配置 —— Task 6.1.1 scoped coverage 决策说明：
 * 全项目语句覆盖率仅 ~4.5%（海量未测业务模块），对全项目设阈值会立即失真。
 * 因此 collectCoverageFrom 限定为高风险模块集合（auth 鉴权 / permission 守卫 /
 * content owner 路径 / sprite-assistant pending+workflow / common fallback），
 * 并对该集合逐路径设 branches >= 80 门槛 + global 聚合兜底
 * （npm run test:cov / CI `npx jest --coverage` 时生效，未达标退出非 0）。
 * 说明：Jest 配置发现顺序中 jest.config.js 优先于 package.json#jest 字段，
 * 本文件生效后 package.json 内旧 jest 字段被忽略（保留无害）。
 */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testRegex: '.*\\.spec\\.ts$',
  // MinIO 间接加载 ESM 版 decode-uri-component，Jest 29 的 CommonJS 环境需先转译。
  transformIgnorePatterns: ['node_modules/(?!decode-uri-component/)'],
  transform: {
    '^.+\\.js$': ['ts-jest', { tsconfig: { allowJs: true, isolatedModules: true } }],
    '^.+\\.ts$': 'ts-jest',
  },
  collectCoverageFrom: [
    // auth 全模块（strategies/guards/services/controllers + RBAC），排除声明式代码
    'src/modules/auth/**/*.(t|j)s',
    '!src/modules/auth/**/*.spec.ts',
    '!src/modules/auth/**/*.module.ts',
    '!src/modules/auth/dto/**',
    // permission 相关：全局守卫 + 权限装饰器体系 + users/rbac 控制器
    'src/common/guards/**/*.(t|j)s',
    '!src/common/guards/**/*.spec.ts',
    'src/common/decorators/**/*.(t|j)s',
    'src/modules/users/controllers/rbac.controller.ts',
    // content owner 路径（service/controller/services），排除声明式代码
    'src/modules/content/**/*.(t|j)s',
    '!src/modules/content/**/*.spec.ts',
    '!src/modules/content/**/*.module.ts',
    '!src/modules/content/dto/**',
    '!src/modules/content/entities/**',
    // sprite-assistant 的 pending/workflow 执行态（高风险，owner + 状态机）
    'src/modules/sprite-assistant/services/pending-execution.service.ts',
    'src/modules/sprite-assistant/services/workflow-orchestrator.service.ts',
    // 兜底矩阵
    'src/common/fallback/**/*.(t|j)s',
    '!src/common/fallback/**/*.spec.ts',
    '!src/common/fallback/*.module.ts',
  ],
  coverageDirectory: './coverage',
  coverageThreshold: {
    // Task 6.1.1：逐路径 branches>=80（路径与上方 collectCoverageFrom 各组一一对应，
    // 单模块回退不会被聚合值掩盖）；global 为聚合兜底，仅作用于被收集集合，
    // 不涉及未收集的业务模块（避免全项目 ~4.5% 基线误伤）。
    'src/modules/auth/**': { branches: 80 },
    'src/common/guards/**': { branches: 80 },
    'src/common/decorators/**': { branches: 80 },
    'src/modules/users/controllers/rbac.controller.ts': { branches: 80 },
    'src/modules/content/**': { branches: 80 },
    'src/modules/sprite-assistant/services/pending-execution.service.ts': { branches: 80 },
    'src/modules/sprite-assistant/services/workflow-orchestrator.service.ts': { branches: 80 },
    'src/common/fallback/**': { branches: 80 },
    global: {
      branches: 80,
    },
  },
  testEnvironment: 'node',
};