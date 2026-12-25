/**
 * 图标映射条目 - 核心类别
 *
 * 包含：基础操作、导航、省略号、状态反馈、用户与权限、
 * 内容与文件、通讯、时间与日历、排序、可见性。
 *
 * 图标来源：lucide-react 1.24.0
 * 设计规范：5.2 高质量 SVG 图标，风格统一，无背景
 */
import {
    Send, Plus, X, Check, Pencil, Trash2, Copy, Save, Download, Upload,
    Share2, History, Search, Settings, RefreshCw, RotateCw, RotateCcw,
    Menu, ArrowLeft, ArrowRight, ArrowUp, ArrowDown,
    ChevronDown, ChevronRight, ChevronLeft, ChevronUp,
    House, LayoutDashboard,
    Ellipsis, EllipsisVertical,
    TriangleAlert, Info, CircleCheckBig, CircleX, LoaderCircle,
    CircleQuestionMark, CircleAlert, BellRing,
    User, Users, UserPlus, UserMinus, Lock, Shield, ShieldCheck, Key, LogOut,
    FileText, File, FilePlus, FilePen, Folder, FolderOpen,
    Image, Video, GitCompare, Scissors, Inbox,
    Bell, MessageSquare, Mail, Phone,
    Calendar, Clock, CalendarClock,
    ArrowDownUp, ArrowUpDown,
    Eye, EyeOff,
    type LucideIcon,
} from 'lucide-react';

/** 核心类别图标映射（基础操作 / 导航 / 状态 / 用户 / 文件 / 通讯 / 时间 / 排序 / 可见性） */
export const coreEntries = {
    // ========== 基础操作 ==========
    Send, Plus, Close: X, Check, Edit: Pencil, Pencil,
    Delete: Trash2, Trash: Trash2, Copy, Save, Download, Upload,
    Share: Share2, ShareAlt: Share2, History, Search,
    Setting: Settings, Settings, Refresh: RefreshCw, Reload: RefreshCw, Sync: RotateCw, RotateCcw, Undo: RotateCcw,

    // ========== 导航 ==========
    Menu, ArrowLeft, ArrowRight, ArrowUp, ArrowDown,
    ChevronDown, ChevronRight, ChevronLeft, ChevronUp,
    Home: House, House, Dashboard: LayoutDashboard, LayoutDashboard, Back: ArrowLeft,

    // ========== 省略号 ==========
    More: Ellipsis, MoreHorizontal: Ellipsis, MoreVertical: EllipsisVertical,
    Ellipsis, EllipsisVertical,

    // ========== 状态反馈 ==========
    Warning: TriangleAlert, Alert: BellRing, AlertCircle: CircleAlert,
    Info, Success: CircleCheckBig, Error: CircleX, Loading: LoaderCircle,
    CheckCircle: CircleCheckBig, CloseCircle: CircleX, WarningCircle: TriangleAlert,
    InfoCircle: Info, QuestionCircle: CircleQuestionMark, HelpCircle: CircleQuestionMark,

    // ========== 用户与权限 ==========
    User, Users, Team: Users, UserPlus, UserMinus, Lock,
    Shield, Safety: Shield, SafetyCertificate: ShieldCheck, ShieldCheck,
    Key, Logout: LogOut, LogOut,

    // ========== 内容与文件 ==========
    FileText, File, FilePlus, FileEdit: FilePen, FilePen,
    Folder, FolderOpen, Image, Picture: Image, Video, VideoCamera: Video,
    Diff: GitCompare, GitCompare, Scissor: Scissors, Scissors, Inbox,

    // ========== 通讯 ==========
    Bell, BellRing, Message: MessageSquare, MessageSquare, Mail, Phone,

    // ========== 时间与日历 ==========
    Calendar, Clock, CalendarClock, Schedule: CalendarClock,

    // ========== 排序 ==========
    Sort: ArrowDownUp, SortAscending: ArrowDownUp, SortDescending: ArrowUpDown,
    ArrowDownUp, ArrowUpDown,

    // ========== 可见性 ==========
    Eye, EyeOff, EyeInvisible: EyeOff,
} as const satisfies Record<string, LucideIcon>;
