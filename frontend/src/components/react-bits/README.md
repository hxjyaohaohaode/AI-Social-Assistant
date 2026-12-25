# React Bits 组件库

本目录存放从 [React Bits](https://www.reactbits.dev/) 迁移而来的动画与交互组件，已适配本项目的 **Umi 4 + React 18 + Antd 5** 技术栈，并遵循《界面设计规范.md》的浅色主题与可访问性要求。

## 设计原则

1. **完整保留原始动效**：每个组件保留 React Bits 原始的全部动画逻辑与交互细节，仅做 JavaScript → TypeScript 转换与浅色主题适配，不做功能删减。
2. **类型安全**：所有 props 均有明确类型定义，禁用 `any`；公共类型集中在 `types.ts`。
3. **浅色主题**：默认色值改为经过灰度调和的近白色阶与中性色，禁用纯硬色（纯黑/纯白/纯品红等），高亮色采用柔和色相。
4. **可访问性**：提供 `prefers-reduced-motion` 降级、键盘焦点环、屏幕阅读器友好标记。

## 依赖

| 依赖 | 用途 | 组件 |
| --- | --- | --- |
| `gsap` | 时间轴/光标闪烁/ScrollTrigger | TextType、ScrollReveal |
| `motion` | 进出场动画/视口检测 | RotatingText、AnimatedList |
| `matter-js` | 物理引擎 | FallingText |
| `mathjs` | 数学计算（预留） | — |
| `ogl` | WebGL（预留） | — |
| `three` | 3D（预留） | — |
| `@types/three` | Three.js 类型（dev） | — |
| `@types/matter-js` | matter-js 类型（dev） | — |

## 已迁移组件清单

| 序号 | 组件 | 说明 | 依赖 |
| --- | --- | --- | --- |
| 1 | `LineSidebar` | 鼠标邻近响应的侧边线型导航 | — |
| 2 | `TextType` | 打字机效果文字（支持循环/反向/变速） | gsap |
| 3 | `FallingText` | 物理掉落文字（matter-js 刚体） | matter-js |
| 4 | `ScrollReveal` | 滚动驱动的逐词揭示 | gsap |
| 5 | `RotatingText` | 循环旋转切换文字（命令式 API） | motion |
| 6 | `AnimatedList` | 滚动入场的动画列表（键盘导航） | motion |

## 使用方式

### 统一导入

```tsx
import { LineSidebar, TextType, RotatingText } from '@/components/react-bits';
```

### 单组件导入

```tsx
import LineSidebar from '@/components/react-bits/LineSidebar/LineSidebar';
```

### 命令式 ref（RotatingText）

```tsx
import { useRef } from 'react';
import RotatingText, { type RotatingTextHandle } from '@/components/react-bits/RotatingText/RotatingText';

const ref = useRef<RotatingTextHandle>(null);
// ref.current?.next()
// ref.current?.previous()
// ref.current?.jumpTo(2)
// ref.current?.reset()
```

## 组件 Props 速查

### LineSidebar

| Prop | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| items | string[] | 内置 12 项 | 侧边栏条目标签 |
| accentColor | string | `#7C6FB0` | 邻近趋近的强调色（柔和紫） |
| textColor | string | `#5C5C63` | 标签静止色（次文字色） |
| markerColor | string | `#8A8A92` | 标记线静止色 |
| showIndex | boolean | true | 显示零填充序号 |
| showMarker | boolean | true | 显示标记线与短刻度 |
| proximityRadius | number | 100 | 鼠标影响半径（px） |
| maxShift | number | 30 | 标签最大水平位移（px） |
| falloff | `'linear'\|'smooth'\|'sharp'` | `'smooth'` | 距离衰减曲线 |
| markerLength | number | 60 | 标记线长度（px） |
| markerGap | number | 0 | 标签与标记线间距（px） |
| tickScale | number | 0.5 | 中间刻度占 markerLength 比例 |
| scaleTick | boolean | true | 中间刻度是否随邻近生长 |
| itemGap | number | 20 | 条目垂直间距（px） |
| fontSize | number | 1.1 | 字号（rem） |
| smoothing | number | 100 | 邻近响应过渡时长（ms） |
| defaultActive | number\|null | null | 默认选中索引 |
| onItemClick | (index, label) => void | — | 点击条目回调 |
| className | string | `''` | 外层附加类名 |

### TextType

| Prop | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| text | string\|string[] | — | 要打字的文本或数组 |
| as | ElementType | `'div'` | 渲染标签 |
| typingSpeed | number | 50 | 打字速度（ms/字符） |
| initialDelay | number | 0 | 初始延迟（ms） |
| pauseDuration | number | 2000 | 句间停留（ms） |
| deletingSpeed | number | 30 | 删除速度（ms/字符） |
| loop | boolean | true | 是否循环 |
| showCursor | boolean | true | 显示光标 |
| hideCursorWhileTyping | boolean | false | 打字时隐藏光标 |
| cursorCharacter | ReactNode | `'\|'` | 光标字符 |
| cursorBlinkDuration | number | 0.5 | 光标闪烁时长（秒） |
| cursorClassName | string | `''` | 光标类名 |
| textColors | string[] | `[]` | 每句颜色 |
| variableSpeed | {min,max} | — | 随机打字速度 |
| onSentenceComplete | (sentence,index) => void | — | 句子完成回调 |
| startOnVisible | boolean | false | 进入视口才开始 |
| reverseMode | boolean | false | 反向打字 |

### FallingText

| Prop | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| text | string | `''` | 要掉落的文本 |
| highlightWords | string[] | `[]` | 高亮词列表 |
| highlightClass | string | `'highlighted'` | 高亮类名 |
| trigger | `'click'\|'hover'\|'auto'\|'scroll'` | `'auto'` | 触发方式 |
| backgroundColor | string | `'transparent'` | 画布背景 |
| wireframes | boolean | false | 线框模式 |
| gravity | number | 1 | 垂直重力 |
| mouseConstraintStiffness | number | 0.2 | 鼠标约束刚度 |
| fontSize | string | `'1rem'` | 文字字号 |
| className | string | `''` | 附加类名 |

### ScrollReveal

| Prop | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| children | ReactNode | — | 文本（字符串则拆词） |
| scrollContainerRef | RefObject\|null | null | 滚动容器 ref，默认 window |
| enableBlur | boolean | true | 启用模糊动画 |
| baseOpacity | number | 0.1 | 单词初始透明度 |
| baseRotation | number | 3 | 容器起始旋转（度） |
| blurStrength | number | 4 | 起始模糊（px） |
| containerClassName | string | `''` | 容器类名 |
| textClassName | string | `''` | 文本类名 |
| rotationEnd | string | `'bottom bottom'` | 旋转动画终点 |
| wordAnimationEnd | string | `'bottom bottom'` | 单词动画终点 |

### RotatingText

| Prop | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| texts | string[] | — | 轮换文本数组 |
| rotationInterval | number | 2000 | 轮换间隔（ms） |
| transition | Transition | spring(damping:25,stiffness:300) | 过渡配置 |
| initial | TargetAndTransition | {y:'100%',opacity:0} | 初始状态 |
| animate | TargetAndTransition | {y:0,opacity:1} | 进场状态 |
| exit | TargetAndTransition | {y:'-120%',opacity:0} | 退场状态 |
| animatePresenceMode | `'wait'\|'sync'\|'popLayout'` | `'wait'` | AnimatePresence 模式 |
| animatePresenceInitial | boolean | false | 是否执行初始动画 |
| staggerDuration | number | 0 | 字符间错峰延迟（秒） |
| staggerFrom | `'first'\|'last'\|'center'\|'random'\|number` | `'first'` | 错峰起点 |
| loop | boolean | true | 是否循环 |
| auto | boolean | true | 自动轮换 |
| splitBy | string | `'characters'` | 拆分方式 |
| onNext | (index) => void | — | 切换回调 |
| mainClassName | string | — | 主容器类名 |
| splitLevelClassName | string | — | 拆分组类名 |
| elementLevelClassName | string | — | 元素类名 |

**命令式句柄（通过 ref）**：`next()` / `previous()` / `jumpTo(index)` / `reset()`

### AnimatedList

| Prop | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| items | string[] | 内置 15 项 | 列表项 |
| onItemSelect | (item,index) => void | — | 选中回调 |
| showGradients | boolean | true | 显示顶/底渐变 |
| enableArrowNavigation | boolean | true | 键盘导航 |
| displayScrollbar | boolean | true | 显示滚动条 |
| initialSelectedIndex | number | -1 | 初始选中索引 |
| className | string | `''` | 容器类名 |
| itemClassName | string | `''` | 条目类名 |

## 使用示例

### LineSidebar

```tsx
import { LineSidebar } from '@/components/react-bits';

<LineSidebar
  items={['概览', '组件', '动画', '背景', '展示']}
  accentColor="#4A6FA5"
  textColor="#5C5C63"
  markerColor="#8A8A92"
  showIndex
  showMarker
  proximityRadius={115}
  maxShift={20}
  falloff="sharp"
  defaultActive={0}
  onItemClick={(index, label) => console.log(index, label)}
/>
```

### TextType

```tsx
import { TextType } from '@/components/react-bits';

<TextType
  text={['顺势而为', '智能体矩阵', '让创作更高效']}
  typingSpeed={35}
  pauseDuration={800}
  showCursor
  cursorCharacter="|"
  deletingSpeed={40}
  cursorBlinkDuration={0.6}
/>
```

### FallingText

```tsx
import { FallingText } from '@/components/react-bits';

<FallingText
  text="React Bits 是一套动画与交互组件库，旨在简化 UI 开发流程。"
  highlightWords={['React', 'Bits', '动画', '交互']}
  trigger="hover"
  gravity={0.56}
  fontSize="1.5rem"
  mouseConstraintStiffness={0.9}
/>
```

### ScrollReveal

```tsx
import { ScrollReveal } from '@/components/react-bits';

<ScrollReveal baseOpacity={0.3} enableBlur baseRotation={5} blurStrength={5}>
  当文字随滚动逐词显现，阅读本身便成为一场仪式。
</ScrollReveal>
```

### RotatingText

```tsx
import { useRef } from 'react';
import { RotatingText, type RotatingTextHandle } from '@/components/react-bits';

const ref = useRef<RotatingTextHandle>(null);

<RotatingText
  ref={ref}
  texts={['创造', '协作', '进化']}
  staggerFrom="last"
  staggerDuration={0.07}
  transition={{ type: 'spring', damping: 30, stiffness: 400 }}
  rotationInterval={1900}
  mainClassName="px-3 py-1 rounded-lg"
  splitLevelClassName="overflow-hidden"
/>
```

### AnimatedList

```tsx
import { AnimatedList } from '@/components/react-bits';

const items = ['任务一', '任务二', '任务三', '任务四', '任务五'];

<AnimatedList
  items={items}
  onItemSelect={(item, index) => console.log(item, index)}
  showGradients
  enableArrowNavigation
  displayScrollbar
/>
```

## 浅色主题适配说明

各组件已按《界面设计规范.md》完成以下适配：

- **LineSidebar**：默认色由纯硬紫 `#A855F7` 改为柔和紫 `#7C6FB0`；文字色改为中性灰 `#5C5C63`。
- **FallingText**：高亮色由 `cyan` 改为柔和青绿 `#4FB3A9`；画布背景透明。
- **AnimatedList**：滚动条/条目/文字/渐变全部由深色（`#120F17`/`#2F293A`/`white`）改为近白色阶（`#F7F8FA`/`#F5F3EF`/`#1A1A1E`/`#FAF9F7`）；选中态用左侧色条 + 微渐变替代深色填充。
- 其余组件原始样式不含硬色，保持中性并补充 `color: inherit` 与可访问性降级。

所有组件均添加了 `@media (prefers-reduced-motion: reduce)` 降级声明，LineSidebar 补充了 `:focus-visible` 焦点环。

## 类型安全

- 所有 props 接口均以 `export interface` 导出，便于消费方复用。
- 公共类型（`ClassName`、`ScrollContainerRef`、回调签名等）集中在 `types.ts`。
- 浅色主题色板常量 `LIGHT_THEME_TOKENS` 也从 `types.ts` 导出，供需要统一色板的场景引用。

## 目录结构

```
react-bits/
├── index.ts                 # 统一导出索引
├── types.ts                 # 公共类型与浅色主题色板
├── README.md                # 本文件
├── LineSidebar/
│   ├── LineSidebar.tsx
│   └── LineSidebar.css
├── TextType/
│   ├── TextType.tsx
│   └── TextType.css
├── FallingText/
│   ├── FallingText.tsx
│   └── FallingText.css
├── ScrollReveal/
│   ├── ScrollReveal.tsx
│   └── ScrollReveal.css
├── RotatingText/
│   ├── RotatingText.tsx
│   └── RotatingText.css
└── AnimatedList/
    ├── AnimatedList.tsx
    └── AnimatedList.css
```

## 验证状态

- TypeScript 严格模式类型检查：见项目根 `tsc --noEmit` 结果。
- 每个组件保留原始 React Bits 的全部动画与交互逻辑，未做功能删减。
- 已适配浅色主题与可访问性（`prefers-reduced-motion`、焦点环、屏幕阅读器标记）。
