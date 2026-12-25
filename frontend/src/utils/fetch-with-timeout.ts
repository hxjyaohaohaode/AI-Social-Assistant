/**
 * 带超时的 fetch 封装（2026-08-22 新增）
 *
 * 设计意图：
 *   - 项目内多处直接使用裸 fetch 下载素材 Blob / 读取文本，无超时控制，
 *     网络异常或资源不可达时 Promise 永远挂起，UI 呈现"卡死"
 *   - 本工具为这些调用点提供统一超时兜底，默认 15s
 *
 * 实现：
 *   - 优先使用 AbortSignal.timeout()（Node 18+ / Chrome 103+ / Firefox 100+ 原生支持）
 *   - 不支持的环境回退手写 AbortController + setTimeout
 *   - 调用方显式传入 signal 时以调用方为准（不叠加内部超时）
 */

/** 默认超时毫秒数 */
export const DEFAULT_FETCH_TIMEOUT_MS = 15000;

export async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs: number = DEFAULT_FETCH_TIMEOUT_MS,
): Promise<Response> {
  // 调用方自带 signal：尊重外部中止语义，不再叠加内部超时
  if (options.signal) {
    return fetch(url, options);
  }

  const supportsNativeTimeout =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function';

  if (supportsNativeTimeout) {
    return fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  }

  // 回退：手写 AbortController（老环境兼容）
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timerId);
  }
}
