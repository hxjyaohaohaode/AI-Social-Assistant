/**
 * 图标映射条目 - 扩展类别
 *
 * 包含：情感反馈、媒体控制、缩放与全屏、主题与设备、
 * 数据与基础设施、图表、AI 与创意、地理、电商与营销、布局、其他。
 *
 * 图标来源：lucide-react 1.24.0
 * 设计规范：5.2 高质量 SVG 图标，风格统一，无背景
 */
import {
    Star, Heart, ThumbsUp, Bookmark, Flag, Tag, Link,
    Play, Pause, Square, SkipForward, SkipBack, Volume2, VolumeX,
    CirclePlay, SquarePlay,
    Maximize, Minimize, Expand, Shrink, ZoomIn, ZoomOut,
    Sun, Moon, Monitor, Smartphone, Tablet,
    Camera, Mic, Headphones, AudioLines,
    Database, Server, Cloud, CloudUpload, CloudDownload, CloudCog,
    Wifi, WifiOff, Activity, Network,
    TrendingUp, TrendingDown, ChartBar, ChartPie, ChartLine, ChartColumnBig,
    Bot, Sparkles, Wand, WandSparkles, Zap, Flame, Rocket, Target,
    Lightbulb, Highlighter, Paintbrush, Palette, FlaskConical,
    Crown, Smile, Coffee, Cpu, Code, Plug,
    Globe, Map, MapPin, Compass, Navigation,
    ShoppingBag, ShoppingCart, CreditCard, DollarSign, Coins, Gift, Trophy,
    LayoutGrid, List, Layers, Columns3, LayoutTemplate,
    BookOpen, Book, Shirt, ArrowLeftRight, MousePointerClick, Unplug,
    Keyboard, Type, AlignLeft, AlignCenter, AlignRight, AlignJustify,
    type LucideIcon,
} from 'lucide-react';

/** 扩展类别图标映射（情感 / 媒体 / 缩放 / 设备 / 数据 / 图表 / AI / 地理 / 电商 / 布局 / 其他） */
export const extraEntries = {
    // ========== 情感反馈 ==========
    Star, Heart, Like: ThumbsUp, ThumbsUp, Bookmark, Flag, Tag, Link,

    // ========== 媒体控制 ==========
    Play, Pause, Stop: Square, Square, SkipForward, SkipBack,
    Volume: Volume2, VolumeOff: VolumeX, Sound: Volume2, Volume2, VolumeX,
    PlayCircle: CirclePlay, PlaySquare: SquarePlay, CirclePlay, SquarePlay,

    // ========== 缩放与全屏 ==========
    Maximize, Minimize, Fullscreen: Maximize, FullscreenExit: Minimize,
    Expand, Shrink, Compress: Shrink, ZoomIn, ZoomOut,

    // ========== 主题与设备 ==========
    Sun, Moon, Monitor, Desktop: Monitor, Mobile: Smartphone, Smartphone, Tablet,
    Camera, Mic, Headphones, Audio: AudioLines, Speaker: Volume2, AudioLines,

    // ========== 数据与基础设施 ==========
    Database, Server, Cloud, CloudUpload, CloudDownload,
    CloudSync: CloudCog, CloudCog, Wifi, WifiOff, Activity, Network, Apartment: Network,

    // ========== 图表 ==========
    TrendingUp, TrendingDown, Rise: TrendingUp,
    BarChart: ChartColumnBig, PieChart: ChartPie, LineChart: ChartLine,
    ChartBar, ChartPie, ChartLine, ChartColumn: ChartColumnBig, ChartColumnBig,

    // ========== AI 与创意 ==========
    Robot: Bot, Bot, Sparkles, Magic: Wand, Wand, WandSparkles,
    Zap, Thunderbolt: Zap, Flame, Fire: Flame, Rocket, Target, Aim: Target,
    Lightbulb, Bulb: Lightbulb, Highlighter, Highlight: Highlighter,
    Paintbrush, FormatPainter: Paintbrush, Palette, BgColors: Palette,
    Experiment: FlaskConical, FlaskConical,
    Crown, Smile, Coffee, Cpu, Code, Api: Plug, Plug,

    // ========== 地理 ==========
    Globe, Global: Globe, Map, MapPin, Environment: MapPin, Compass, Navigation,

    // ========== 电商与营销 ==========
    ShoppingBag, Shopping: ShoppingBag, ShoppingCart, CreditCard,
    DollarSign, Dollar: DollarSign, Coins, Gift, Trophy,

    // ========== 布局 ==========
    LayoutGrid, Grid: LayoutGrid, Appstore: LayoutGrid,
    List, Layers, Columns: Columns3, Columns3,
    Layout: LayoutTemplate, LayoutTemplate, Border: Square,

    // ========== 其他 ==========
    Read: BookOpen, Book, BookOpen, Skin: Shirt, Shirt,
    Swap: ArrowLeftRight, ArrowLeftRight,
    Interaction: MousePointerClick, MousePointerClick,
    Disconnect: Unplug, Unplug,
    Keyboard,

    // ========== 文本排版 ==========
    Type, AlignLeft, AlignCenter, AlignRight, AlignJustify,
} as const satisfies Record<string, LucideIcon>;
