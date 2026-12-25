import { useState, useEffect, useRef, useCallback } from 'react';
import { App } from 'antd';
import { authorizeOAuth } from '@/services/matrix';
import type { Platform } from '@/types/account';
import { platformLabels } from './constants';
import type { AccountAddModalProps, OAuthStep } from './constants';

/** OAuth 授权流程对外暴露的状态与动作集合 */
export interface OAuthBindFlowApi {
  oauthPlatform: Platform;
  oauthStep: OAuthStep;
  oauthLoading: boolean;
  oauthError: string;
  cookieMode: boolean;
  handlePlatformChange: (val: Platform) => void;
  handleOAuthBind: () => Promise<void>;
  handleClose: () => void;
  handleCookieSuccess: () => void;
  handleCookieCancel: () => void;
  clearError: () => void;
  goToSettings: () => void;
  /** Task 2.1: 主动进入 Cookie 绑定模式（OAuth 能力未开放时的替代入口） */
  enterCookieMode: () => void;
}

/** OAuth 授权窗口尺寸常量 */
const OAUTH_WINDOW_WIDTH = 600;
const OAUTH_WINDOW_HEIGHT = 700;

/**
 * 打开 OAuth 授权弹窗，返回 Window 引用（被拦截时返回 null）。
 * 居中定位，与原实现保持一致。
 */
function openOAuthPopup(authUrl: string): Window | null {
  const left = (window.screen.width - OAUTH_WINDOW_WIDTH) / 2;
  const top = (window.screen.height - OAUTH_WINDOW_HEIGHT) / 2;
  return window.open(
    authUrl,
    'oauth-bind',
    `width=${OAUTH_WINDOW_WIDTH},height=${OAUTH_WINDOW_HEIGHT},left=${left},top=${top},scrollbars=yes`,
  );
}

/** 从 axios 错误中结构化提取用户可读的错误信息 */
function extractAxiosError(err: unknown): string {
  const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
  return axiosErr?.response?.data?.message || axiosErr?.message || '发起授权失败';
}

/**
 * OAuth 授权绑定流程的自定义 Hook。
 *
 * 封装完整流程的状态管理与副作用：
 * 1. 监听 message 事件接收授权回调
 * 2. 监听弹窗关闭（用户手动关闭未完成授权）
 * 3. 调用后端 authorizeOAuth 获取授权 URL
 * 4. 对不支持 OAuth 的平台降级到 Cookie 绑定模式
 *
 * 拆分为独立 Hook 使 OAuthBindPanel 组件函数保持简短（设计规范要求 ≤50 行）。
 */
export function useOAuthBindFlow({ open, onClose, onSuccess }: AccountAddModalProps): OAuthBindFlowApi {
  const { message } = App.useApp();
  const oauthWindow = useRef<Window | null>(null);
  const oauthStateRef = useRef('');

  const [oauthPlatform, setOauthPlatform] = useState<Platform>('douyin');
  const [oauthStep, setOauthStep] = useState<OAuthStep>(0);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [oauthError, setOauthError] = useState('');
  const [cookieMode, setCookieMode] = useState(false);

  const resetState = useCallback(() => {
    setOauthStep(0);
    setOauthLoading(false);
    setOauthError('');
    setCookieMode(false);
    oauthStateRef.current = '';
    if (oauthWindow.current && !oauthWindow.current.closed) {
      oauthWindow.current.close();
    }
    oauthWindow.current = null;
  }, []);

  const handleClose = useCallback(() => {
    resetState();
    onClose();
  }, [resetState, onClose]);

  // 模态框打开时重置状态
  useEffect(() => {
    if (open) {
      resetState();
      setOauthPlatform('douyin');
    }
  }, [open, resetState]);

  // 监听 OAuth 授权回调 message
  useEffect(() => {
    const handleOAuthMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'OAUTH_SUCCESS') {
        const { platform: msgPlatform } = event.data as { accountId: string; platform: Platform };
        if (msgPlatform !== oauthPlatform) return;
        setOauthStep(3);
        setOauthLoading(false);
        message.success(`${platformLabels[oauthPlatform]}账号绑定成功！`);
        setTimeout(() => {
          onSuccess();
          handleClose();
        }, 1500);
      } else if (event.data?.type === 'OAUTH_ERROR') {
        const { reason } = event.data as { reason?: string };
        setOauthStep(0);
        setOauthLoading(false);
        setOauthError(reason || '授权失败，请重试');
        if (oauthWindow.current) {
          oauthWindow.current.close();
          oauthWindow.current = null;
        }
      }
    };
    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [oauthPlatform, onSuccess, message, handleClose]);

  // 监听 OAuth 弹窗被用户手动关闭且未完成授权
  useEffect(() => {
    if (!open) return;
    const checkPopupClosed = setInterval(() => {
      if (oauthWindow.current && oauthWindow.current.closed && oauthStep === 2) {
        clearInterval(checkPopupClosed);
        if (oauthStateRef.current) {
          setOauthStep(0);
          setOauthLoading(false);
          setOauthError('授权窗口已关闭但未完成授权，请重试');
          oauthWindow.current = null;
        }
      }
    }, 1000);
    return () => clearInterval(checkPopupClosed);
  }, [open, oauthStep]);

  const handlePlatformChange = (val: Platform) => {
    if (oauthWindow.current && !oauthWindow.current.closed) {
      oauthWindow.current.close();
      oauthWindow.current = null;
    }
    setOauthPlatform(val);
    setOauthStep(0);
    setOauthError('');
    setCookieMode(false);
    oauthStateRef.current = '';
  };

  const handleOAuthBind = async () => {
    setOauthLoading(true);
    setOauthError('');
    setOauthStep(1);
    try {
      const result = await authorizeOAuth({ platform: oauthPlatform });
      const { authUrl, state, bindMode, message: serverMsg } = result.data;

      if (bindMode === 'cookie') {
        setCookieMode(true);
        setOauthStep(0);
        setOauthLoading(false);
        if (serverMsg) message.info(serverMsg);
        return;
      }

      if (!authUrl) {
        const errMsg =
          serverMsg ||
          '未获取到授权地址，请检查：\n1. 系统设置→API密钥中是否配置了对应平台的密钥\n2. 后端环境变量是否正确设置';
        setOauthError(errMsg);
        setOauthStep(0);
        setOauthLoading(false);
        return;
      }

      if (state) oauthStateRef.current = state;
      setOauthStep(2);

      oauthWindow.current = openOAuthPopup(authUrl);
      if (!oauthWindow.current) {
        setOauthError('弹窗被浏览器拦截，请允许弹窗后重试');
        setOauthStep(0);
        setOauthLoading(false);
      }
    } catch (err: unknown) {
      setOauthError(extractAxiosError(err));
      setOauthStep(0);
      setOauthLoading(false);
    }
  };

  const handleCookieSuccess = () => {
    setCookieMode(false);
    onSuccess();
    onClose();
  };

  const handleCookieCancel = () => {
    setCookieMode(false);
  };

  const clearError = () => setOauthError('');

  // Task 2.1: OAuth 能力未开放时，允许视图层直接切换到 Cookie 绑定替代路径
  const enterCookieMode = useCallback(() => {
    setOauthStep(0);
    setOauthLoading(false);
    setOauthError('');
    setCookieMode(true);
  }, []);

  const goToSettings = () => {
    handleClose();
    window.location.href = '/settings/platform';
  };

  return {
    oauthPlatform,
    oauthStep,
    oauthLoading,
    oauthError,
    cookieMode,
    handlePlatformChange,
    handleOAuthBind,
    handleClose,
    handleCookieSuccess,
    handleCookieCancel,
    clearError,
    goToSettings,
    enterCookieMode,
  };
}
