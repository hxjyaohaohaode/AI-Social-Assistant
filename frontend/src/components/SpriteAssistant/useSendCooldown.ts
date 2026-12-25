import { useState, useRef, useCallback, useEffect } from 'react';
import { COOLDOWN_SECONDS } from './constants';

/**
 * 发送防抖倒计时 Hook。
 *
 * 设计意图：启动后倒计时 N 秒，期间禁用发送按钮并显示倒计时数字，
 * 避免用户连续点击导致重复请求与服务端压力。
 * 卸载时自动清理定时器，防止 setState on unmounted 警告。
 */
export const useSendCooldown = (): {
  sendCooldown: number;
  startCooldown: () => void;
} => {
  const [sendCooldown, setSendCooldown] = useState(0);
  const cooldownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startCooldown = useCallback((): void => {
    setSendCooldown(COOLDOWN_SECONDS);
    if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
    cooldownTimerRef.current = setInterval(() => {
      setSendCooldown((prev) => {
        if (prev <= 1) {
          if (cooldownTimerRef.current) {
            clearInterval(cooldownTimerRef.current);
            cooldownTimerRef.current = null;
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, []);

  useEffect(() => {
    return (): void => {
      if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
    };
  }, []);

  return { sendCooldown, startCooldown };
};
