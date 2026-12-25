import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
} from 'react';
import { useAnimationFrame } from 'motion/react';
import { Check, Copy, Terminal } from 'lucide-react';
import './CodeBlock.less';

/**
 * prefers-reduced-motion 检测（mount 读取 + change 监听）。
 * 不用 motion 的 useReducedMotion：经实测（jsdom + MotionConfig always）它不读
 * MotionConfig、仅读系统 matchMedia 且首帧返回 null，无法驱动受控测试分支。
 */
const usePrefersReducedMotion = (): boolean => {
  const [reduced, setReduced] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent): void => setReduced(e.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }, []);
  return reduced;
};

/**
 * CodeBlock —— 逐字符注入动画的代码块（自研，源文档 43 仅有 API 定义）
 *
 * 设计要点：
 * 1. motion useAnimationFrame 按 elapsed/duration 计算注入进度，easeOutCubic
 *    使打字先快后慢；writing=false 或 reduce-motion 时直出完整代码。
 * 2. 玻璃质感头部（backdrop-blur + 半透明近白）：语言标签 + Copy 按钮，
 *    复制成功后图标切换为 Check 并短暂显示成功色反馈。
 * 3. 浅色 github-light 风格配色：底色近白微渐变、等宽字体、轻量 token 高亮
 *    （关键字/字符串/注释/数字/函数名），全部使用项目浅色宪法色板变量。
 * 4. 高亮为 demo 级正则扫描，不保证语言规范级精确（已知限制）。
 */

export type CodeTokenKind =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'comment'
  | 'number'
  | 'function';

export interface CodeToken {
  text: string;
  kind: CodeTokenKind;
}

export interface CodeBlockProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** 要展示的代码文本 */
  code: string;
  /** 语言标识（用于头部标签与注释风格判定），默认 'tsx' */
  lang?: string;
  /** 是否开启逐字符注入动画，默认 false（直出） */
  writing?: boolean;
  /** 注入动画总时长（毫秒），默认 5000 */
  duration?: number;
  /** 注入动画完成后回调（直出模式下挂载即触发） */
  onComplete?: () => void;
  /** 是否显示玻璃头部（语言标签 + 复制按钮），默认 true */
  showHeader?: boolean;
}

/** 关键字集合（TS/JS 为主，demo 级覆盖） */
const KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while',
  'do', 'switch', 'case', 'break', 'continue', 'import', 'from', 'export',
  'default', 'class', 'extends', 'implements', 'new', 'delete', 'typeof',
  'instanceof', 'in', 'of', 'async', 'await', 'try', 'catch', 'finally',
  'throw', 'this', 'super', 'static', 'get', 'set', 'type', 'interface',
  'enum', 'namespace', 'declare', 'as', 'is', 'null', 'undefined', 'true',
  'false', 'void', 'yield', 'public', 'private', 'protected', 'readonly',
]);

/** 以 # 作为行注释的语言（避免把 JS 私有字段 #x 误判为注释） */
const HASH_COMMENT_LANGS = new Set([
  'sh', 'bash', 'zsh', 'shell', 'python', 'py', 'yaml', 'yml', 'css',
  'less', 'scss', 'sass', 'ruby', 'rb', 'perl', 'r', 'toml', 'ini',
  'dockerfile', 'makefile', 'conf',
]);

const buildTokenRegex = (hashComment: boolean): RegExp =>
  new RegExp(
    `(${[
      '//[^\\n]*',
      hashComment ? '#[^\\n]*' : null,
      "'[^'\\n]*'",
      '"[^"\\n]*"',
      '`[^`\\n]*`',
      '\\b\\d+(?:\\.\\d+)?\\b',
      '\\b[A-Za-z_$][\\w$]*\\b',
    ]
      .filter(Boolean)
      .join('|')})`,
    'g',
  );

const classifyToken = (text: string, followedByParen: boolean): CodeTokenKind => {
  if (text.startsWith('//') || text.startsWith('#')) return 'comment';
  if (text.startsWith("'") || text.startsWith('"') || text.startsWith('`')) return 'string';
  if (/^\d/.test(text)) return 'number';
  if (KEYWORDS.has(text)) return 'keyword';
  if (followedByParen) return 'function';
  return 'plain';
};

/** 轻量正则扫描分词（demo 级，非语言规范级） */
export const tokenizeCode = (code: string, lang: string): CodeToken[] => {
  const hashComment = HASH_COMMENT_LANGS.has(lang.toLowerCase());
  const re = buildTokenRegex(hashComment);
  const tokens: CodeToken[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = re.exec(code);
  while (match !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: code.slice(lastIndex, match.index), kind: 'plain' });
    }
    const text = match[0];
    const nextChar = code[match.index + text.length];
    tokens.push({ text, kind: classifyToken(text, nextChar === '(') });
    lastIndex = match.index + text.length;
    match = re.exec(code);
  }
  if (lastIndex < code.length) {
    tokens.push({ text: code.slice(lastIndex), kind: 'plain' });
  }
  return tokens;
};

/** 按可见字符数截断 token 流（部分 token 截断保留其 kind） */
export const sliceTokens = (tokens: CodeToken[], visibleCount: number): CodeToken[] => {
  const out: CodeToken[] = [];
  let remain = visibleCount;
  for (const token of tokens) {
    if (remain <= 0) break;
    if (token.text.length <= remain) {
      out.push(token);
      remain -= token.text.length;
    } else {
      out.push({ text: token.text.slice(0, remain), kind: token.kind });
      remain = 0;
    }
  }
  return out;
};

const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

const CodeBlock = ({
  code,
  lang = 'tsx',
  writing = false,
  duration = 5000,
  onComplete,
  showHeader = true,
  className = '',
  ...rest
}: CodeBlockProps) => {
  const prefersReducedMotion = usePrefersReducedMotion();
  const animate = writing && !prefersReducedMotion;

  const [shownCount, setShownCount] = useState<number>(animate ? 0 : code.length);
  const [copied, setCopied] = useState<boolean>(false);
  const startRef = useRef<number | null>(null);
  const completedRef = useRef<boolean>(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 直出模式 / reduce-motion：直接显示全部字符
  useEffect(() => {
    if (!animate) {
      startRef.current = null;
      setShownCount(code.length);
    } else {
      startRef.current = null;
      completedRef.current = false;
      setShownCount(0);
    }
  }, [animate, code]);

  // motion useAnimationFrame 逐字符注入：按 elapsed/duration 计算进度
  useAnimationFrame((time) => {
    if (!animate || shownCount >= code.length) return;
    if (startRef.current === null) startRef.current = time;
    const elapsed = time - startRef.current;
    const progress = Math.min(elapsed / duration, 1);
    setShownCount(Math.ceil(easeOutCubic(progress) * code.length));
  });

  // onComplete：一次性触发（直出模式挂载即触发）
  useEffect(() => {
    if (shownCount >= code.length && !completedRef.current) {
      completedRef.current = true;
      onComplete?.();
    }
  }, [shownCount, onComplete]);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const tokens = useMemo(() => tokenizeCode(code, lang), [code, lang]);
  const visibleTokens = useMemo(
    () => sliceTokens(tokens, shownCount),
    [tokens, shownCount],
  );
  const typing = animate && shownCount < code.length;

  const handleCopy = async (): Promise<void> => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // 剪贴板不可用（非安全上下文/权限拒绝）时不显示成功反馈，保持诚实交互
      setCopied(false);
    }
  };

  return (
    <div className={`bits-code-block ${className}`} {...rest}>
      {showHeader && (
        <div className="bits-code-block__header">
          <Terminal size={14} className="bits-code-block__header-icon" aria-hidden="true" />
          <span className="bits-code-block__lang">{lang}</span>
          <button
            type="button"
            className={`bits-code-block__copy ${copied ? 'is-copied' : ''}`}
            onClick={handleCopy}
            aria-label={copied ? '已复制' : '复制代码'}
          >
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            <span>{copied ? '已复制' : '复制'}</span>
          </button>
        </div>
      )}
      <pre className="bits-code-block__pre">
        <code className="bits-code-block__code" aria-label={code}>
          {visibleTokens.map((token, index) => (
            <span key={index} className={`bits-code-block__t bits-code-block__t--${token.kind}`}>
              {token.text}
            </span>
          ))}
          {typing && <span className="bits-code-block__caret" aria-hidden="true" />}
        </code>
      </pre>
    </div>
  );
};

export { CodeBlock };
export default CodeBlock;
