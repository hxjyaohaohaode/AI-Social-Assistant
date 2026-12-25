# Icon 组件

基于 [lucide-react](https://lucide.dev/) 的统一 SVG 图标组件，作为项目唯一的图标入口。

> 依据《界面设计规范.md》第五章：全面禁止使用 Emoji 充当系统图标，所有图标使用高质量 SVG，风格统一、线宽一致。

## 目录

- [安装](#安装)
- [基本用法](#基本用法)
- [Props](#props)
- [完整图标名列表](#完整图标名列表)
- [Antd 图标迁移对照表](#antd-图标迁移对照表)
- [注意事项](#注意事项)

## 安装

依赖已在 `package.json` 中声明：

```bash
npm install lucide-react
```

当前版本：`lucide-react@^1.24.0`

## 基本用法

```tsx
import Icon from '@/components/Icon';

// 基本使用
<Icon name="Send" />

// 自定义尺寸与颜色
<Icon name="Robot" size={24} color="var(--accent-blue)" />

// Loading 状态（自动旋转）
<Icon name="Loading" size={20} />

// 填充图标（替代 Antd 的 StarFilled / HeartFilled 等）
<Icon name="Star" fill color="#fadb14" />
<Icon name="Heart" fill color="#eb2f96" />

// 带无障碍标签
<Icon name="Download" title="下载文件" />

// 可点击图标
<Icon name="Plus" onClick={() => setModalOpen(true)} />

// 手动旋转（非 Loading 图标）
<Icon name="Sync" spin />
```

## Props

| 属性         | 类型                      | 默认值 | 说明                                                                 |
| ------------ | ------------------------- | ------ | -------------------------------------------------------------------- |
| `name`       | `IconName`                | -      | 图标名称（必填，见下方完整列表）                                     |
| `size`       | `number`                  | `18`   | 图标尺寸（px）                                                       |
| `color`      | `string`                  | -      | 图标颜色，支持 CSS 颜色值与 CSS 变量，不传则继承 `currentColor`       |
| `strokeWidth`| `number`                  | `2`    | 描边宽度，与 Lucide 官方默认一致                                     |
| `className`  | `string`                  | -      | 自定义类名                                                           |
| `style`      | `React.CSSProperties`     | -      | 自定义内联样式                                                       |
| `onClick`    | `() => void`              | -      | 点击回调                                                             |
| `fill`       | `boolean`                 | `false`| 是否填充图标（用于替代 Antd 的 Filled 图标）                         |
| `spin`       | `boolean`                 | `false`| 是否旋转（`name="Loading"` 时自动启用）                              |
| `title`      | `string`                  | -      | 无障碍标签，提供时设置 `aria-label` 与 `role="img"`                  |

## 完整图标名列表

共 **235** 个可用图标名（含语义别名），按类别组织如下：

### 基础操作（21）

`Send` `Plus` `Close` `Check` `Edit` `Pencil` `Delete` `Trash` `Copy` `Save` `Download` `Upload` `Share` `ShareAlt` `History` `Search` `Setting` `Settings` `Refresh` `Reload` `Sync`

### 导航（14）

`Menu` `ArrowLeft` `ArrowRight` `ArrowUp` `ArrowDown` `ChevronDown` `ChevronRight` `ChevronLeft` `ChevronUp` `Home` `House` `Dashboard` `LayoutDashboard` `Back`

### 省略号（5）

`More` `MoreHorizontal` `MoreVertical` `Ellipsis` `EllipsisVertical`

### 状态反馈（13）

`Warning` `Alert` `AlertCircle` `Info` `Success` `Error` `Loading` `CheckCircle` `CloseCircle` `WarningCircle` `InfoCircle` `QuestionCircle` `HelpCircle`

### 用户与权限（13）

`User` `Users` `Team` `UserPlus` `UserMinus` `Lock` `Shield` `Safety` `SafetyCertificate` `ShieldCheck` `Key` `Logout` `LogOut`

### 内容与文件（16）

`FileText` `File` `FilePlus` `FileEdit` `FilePen` `Folder` `FolderOpen` `Image` `Picture` `Video` `VideoCamera` `Diff` `GitCompare` `Scissor` `Scissors` `Inbox`

### 通讯（6）

`Bell` `BellRing` `Message` `MessageSquare` `Mail` `Phone`

### 时间与日历（4）

`Calendar` `Clock` `CalendarClock` `Schedule`

### 排序（5）

`Sort` `SortAscending` `SortDescending` `ArrowDownUp` `ArrowUpDown`

### 可见性（3）

`Eye` `EyeOff` `EyeInvisible`

### 情感反馈（8）

`Star` `Heart` `Like` `ThumbsUp` `Bookmark` `Flag` `Tag` `Link`

### 媒体控制（15）

`Play` `Pause` `Stop` `Square` `SkipForward` `SkipBack` `Volume` `VolumeOff` `Sound` `Volume2` `VolumeX` `PlayCircle` `PlaySquare` `CirclePlay` `SquarePlay`

### 缩放与全屏（9）

`Maximize` `Minimize` `Fullscreen` `FullscreenExit` `Expand` `Shrink` `Compress` `ZoomIn` `ZoomOut`

### 主题与设备（13）

`Sun` `Moon` `Monitor` `Desktop` `Mobile` `Smartphone` `Tablet` `Camera` `Mic` `Headphones` `Audio` `Speaker` `AudioLines`

### 数据与基础设施（12）

`Database` `Server` `Cloud` `CloudUpload` `CloudDownload` `CloudSync` `CloudCog` `Wifi` `WifiOff` `Activity` `Network` `Apartment`

### 图表（11）

`TrendingUp` `TrendingDown` `Rise` `BarChart` `PieChart` `LineChart` `ChartBar` `ChartPie` `ChartLine` `ChartColumn` `ChartColumnBig`

### AI 与创意（30）

`Robot` `Bot` `Sparkles` `Magic` `Wand` `WandSparkles` `Zap` `Thunderbolt` `Flame` `Fire` `Rocket` `Target` `Aim` `Lightbulb` `Bulb` `Highlighter` `Highlight` `Paintbrush` `FormatPainter` `Palette` `BgColors` `Experiment` `FlaskConical` `Crown` `Smile` `Coffee` `Cpu` `Code` `Api` `Plug`

### 地理（7）

`Globe` `Global` `Map` `MapPin` `Environment` `Compass` `Navigation`

### 电商与营销（9）

`ShoppingBag` `Shopping` `ShoppingCart` `CreditCard` `DollarSign` `Dollar` `Coins` `Gift` `Trophy`

### 布局（10）

`LayoutGrid` `Grid` `Appstore` `List` `Layers` `Columns` `Columns3` `Layout` `LayoutTemplate` `Border`

### 其他（11）

`Read` `Book` `BookOpen` `Skin` `Shirt` `Swap` `ArrowLeftRight` `Interaction` `MousePointerClick` `Disconnect` `Unplug`

## Antd 图标迁移对照表

> 本表覆盖项目中实际使用到的全部 88 个 `@ant-design/icons` 图标。

| Antd 图标                    | Icon `name`          | 备注                          |
| ---------------------------- | -------------------- | ----------------------------- |
| `AlertOutlined`              | `Alert`              |                               |
| `AimOutlined`                | `Aim`                |                               |
| `ApartmentOutlined`          | `Apartment`          |                               |
| `ApiOutlined`                | `Api`                |                               |
| `AppstoreOutlined`           | `Appstore`           |                               |
| `ArrowLeftOutlined`          | `ArrowLeft`          |                               |
| `AudioOutlined`              | `Audio`              |                               |
| `BarChartOutlined`           | `BarChart`           |                               |
| `BgColorsOutlined`           | `BgColors`           |                               |
| `BellOutlined`               | `Bell`               |                               |
| `BookOutlined`               | `Book`               |                               |
| `BorderOutlined`             | `Border`             |                               |
| `BulbOutlined`               | `Bulb`               |                               |
| `CalendarOutlined`           | `Calendar`           |                               |
| `CameraOutlined`             | `Camera`             |                               |
| `CheckCircleOutlined`        | `CheckCircle`        |                               |
| `CheckCircleFilled`          | `CheckCircle`        | 配合 `fill` 属性              |
| `CheckOutlined`              | `Check`              |                               |
| `ClockCircleOutlined`        | `Clock`              |                               |
| `CloseCircleOutlined`        | `CloseCircle`        |                               |
| `CloseCircleFilled`          | `CloseCircle`        | 配合 `fill` 属性              |
| `CloseOutlined`              | `Close`              |                               |
| `CloudDownloadOutlined`      | `CloudDownload`      |                               |
| `CloudSyncOutlined`          | `CloudSync`          |                               |
| `CoffeeOutlined`             | `Coffee`             |                               |
| `CompassOutlined`            | `Compass`            |                               |
| `CopyOutlined`               | `Copy`               |                               |
| `CrownOutlined`              | `Crown`              |                               |
| `DashboardOutlined`          | `Dashboard`          |                               |
| `DeleteOutlined`             | `Delete`             |                               |
| `DesktopOutlined`            | `Desktop`            |                               |
| `DiffOutlined`               | `Diff`               |                               |
| `DisconnectOutlined`         | `Disconnect`         |                               |
| `DollarOutlined`             | `Dollar`             |                               |
| `EditOutlined`               | `Edit`               |                               |
| `EnvironmentOutlined`        | `Environment`        |                               |
| `ExperimentOutlined`         | `Experiment`         |                               |
| `EyeOutlined`                | `Eye`                |                               |
| `FileTextOutlined`           | `FileText`           |                               |
| `FormatPainterOutlined`      | `FormatPainter`      |                               |
| `GlobalOutlined`             | `Global`             |                               |
| `HeartOutlined`              | `Heart`              |                               |
| `HighlightOutlined`          | `Highlight`          |                               |
| `HistoryOutlined`            | `History`            |                               |
| `HomeOutlined`               | `Home`               |                               |
| `InboxOutlined`              | `Inbox`              |                               |
| `InfoCircleOutlined`         | `InfoCircle`         |                               |
| `InteractionOutlined`        | `Interaction`        |                               |
| `LikeOutlined`               | `Like`               |                               |
| `LineChartOutlined`          | `LineChart`          |                               |
| `LinkOutlined`               | `Link`               |                               |
| `LoadingOutlined`            | `Loading`            | 自动旋转                      |
| `LogoutOutlined`             | `Logout`             |                               |
| `MessageOutlined`            | `Message`            |                               |
| `MobileOutlined`             | `Mobile`             |                               |
| `MoonOutlined`               | `Moon`               |                               |
| `PhoneOutlined`              | `Phone`              |                               |
| `PictureOutlined`            | `Picture`            |                               |
| `PlayCircleOutlined`         | `PlayCircle`         |                               |
| `PlaySquareOutlined`         | `PlaySquare`         |                               |
| `PlusOutlined`               | `Plus`               |                               |
| `QuestionCircleOutlined`     | `QuestionCircle`     |                               |
| `ReadOutlined`               | `Read`               |                               |
| `ReloadOutlined`             | `Reload`             |                               |
| `RiseOutlined`               | `Rise`               |                               |
| `RobotOutlined`              | `Robot`              |                               |
| `RocketOutlined`             | `Rocket`             |                               |
| `SafetyCertificateOutlined`  | `SafetyCertificate`  |                               |
| `SaveOutlined`               | `Save`               |                               |
| `ScheduleOutlined`           | `Schedule`           |                               |
| `ScissorOutlined`            | `Scissor`            |                               |
| `SearchOutlined`             | `Search`             |                               |
| `SendOutlined`               | `Send`               |                               |
| `SettingOutlined`            | `Setting`            |                               |
| `ShoppingOutlined`           | `Shopping`           |                               |
| `SkinOutlined`               | `Skin`               |                               |
| `SmileOutlined`              | `Smile`              |                               |
| `SoundOutlined`              | `Sound`              |                               |
| `StarOutlined`               | `Star`               |                               |
| `StarFilled`                 | `Star`               | 配合 `fill` 属性              |
| `SunOutlined`                | `Sun`                |                               |
| `SwapOutlined`               | `Swap`               |                               |
| `SyncOutlined`               | `Sync`               |                               |
| `TagOutlined`                | `Tag`                |                               |
| `TeamOutlined`               | `Team`               |                               |
| `ThunderboltOutlined`        | `Thunderbolt`        |                               |
| `UploadOutlined`             | `Upload`             |                               |
| `VideoCameraOutlined`        | `VideoCamera`        |                               |
| `WarningOutlined`            | `Warning`            |                               |

## 注意事项

### 1. fill 填充图标

Antd 区分 `Outlined`（线框）与 `Filled`（填充）两种图标，Lucide 通过 `fill` 属性统一处理：

```tsx
// Antd: <StarOutlined />
<Icon name="Star" />

// Antd: <StarFilled />
<Icon name="Star" fill color="#fadb14" />
```

需要配合 `fill` 属性的 Antd Filled 图标：`StarFilled`、`HeartFilled`、`FireFilled`、`CheckCircleFilled`、`CloseCircleFilled` 等。

### 2. Loading 自动旋转

`name="Loading"` 时组件自动添加 `icon-spin` 旋转动画，无需手动设置 `spin`：

```tsx
<Icon name="Loading" />  {/* 自动旋转 */}
<Icon name="Sync" spin />  {/* 手动旋转其他图标 */}
```

旋转动画已内置 `prefers-reduced-motion` 降级（见 `index.less`），遵循 WCAG 2.1 SC 2.3.3。

### 3. 颜色继承

不传 `color` 时，图标继承父元素的 `color`（即 `currentColor`）。推荐通过 CSS 控制颜色以保持与主题的一致性：

```tsx
// 推荐：通过 CSS 变量
<Icon name="Send" color="var(--accent-blue)" />

// 也支持直接传颜色值
<Icon name="Warning" color="#e85d5d" />
```

### 4. 无障碍

- 装饰性图标（不传 `title`）：自动设置 `aria-hidden="true"`，屏幕阅读器跳过
- 语义图标（传 `title`）：自动设置 `aria-label` 与 `role="img"`

```tsx
<Icon name="Download" title="下载附件" />
```

### 5. 与 Antd 图标混用禁止

依据《界面设计规范.md》，禁止在同一界面混用 Antd Outlined 图标与 Lucide 图标。新代码统一使用 `Icon` 组件；现有 Antd 图标的替换属于 Phase 4 工作，本次仅搭建体系。

### 6. SpriteAssistant 例外

`SpriteAssistant` 组件中保留 emoji 作为状态指示器，不替换为 SVG 图标。这是规范允许的唯一例外。

### 7. lucide-react 1.x 重命名说明

本项目使用 lucide-react 1.24.0，相比 0.x 版本部分图标被重命名。以下为常见变更，组件内已处理映射，使用者无需关心：

| 旧名称 (0.x)       | 新名称 (1.x)         |
| ------------------- | -------------------- |
| `Home`              | `House`              |
| `PlayCircle`        | `CirclePlay`         |
| `HelpCircle`        | `CircleQuestionMark` |
| `CheckCircle2`      | `CircleCheckBig`     |
| `Loader2`           | `LoaderCircle`       |
| `XCircle`           | `CircleX`            |
| `AlertTriangle`     | `TriangleAlert`      |
| `BarChart3`         | `ChartColumnBig`     |
| `LineChart`         | `ChartLine`          |
| `Filter`            | `Funnel`             |
| `MoreHorizontal`    | `Ellipsis`           |
| `MoreVertical`      | `EllipsisVertical`   |
| `Wand2`             | `Wand`               |

## 文件结构

```
src/components/Icon/
├── icons.ts        # 图标导入与映射表、IconName 类型定义
├── index.tsx       # Icon 组件实现
├── index.less      # spin 旋转动画样式
└── README.md       # 本文档
```
