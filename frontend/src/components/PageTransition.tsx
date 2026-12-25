/**
 * 页面过渡动画组件（UX 优化任务 4.1）
 *
 * 基于 motion/react（项目已安装 motion ^12.42.2）实现路由切换时的淡入 + 轻微上移动画。
 *
 * 设计依据：《界面设计规范.md》
 *   - 第六章 6.1 极致丝滑：仅操作 opacity / y（transform），GPU 加速，60fps
 *   - 第六章 6.2 Spring 物理动画：使用 spring 替代线性 ease-in-out
 *   - 第六章 6.4 渐进式动效：路由切换属于大范围过渡，时长 280ms（区间 300-500ms 下限）
 *   - 第六章 6.5 无障碍动效：尊重 prefers-reduced-motion，开启时降级为瞬时切换
 *
 * 使用方式（在 BasicLayout 中包裹 Outlet）：
 *   <PageTransition location={location}>
 *     <Outlet />
 *   </PageTransition>
 *
 * 注意：
 *   - 通过 location.pathname 作为 motion key，路由变化时触发 AnimatePresence 切换
 *   - 仅对 main content 区做过渡，不影响侧边栏 / 顶部 / 浮层
 *   - mode="wait" 确保旧页面先退场再进场，避免重叠闪烁
 *
 * 信息时效：截至 2026-07-19
 */
import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export interface PageTransitionProps {
  /** 当前 location 对象，取 pathname 作为切换 key */
  location: { pathname: string };
  /** 子节点（通常为 <Outlet />） */
  children: React.ReactNode;
}

const PageTransition: React.FC<PageTransitionProps> = ({ location, children }) => {
  const shouldReduceMotion = useReducedMotion();

  // 无障碍：用户开启「减少动态效果」时降级为瞬时切换（规范 6.5）
  const variants = shouldReduceMotion
    ? {
        initial: { opacity: 1 },
        animate: { opacity: 1 },
        exit: { opacity: 1 },
      }
    : {
        // 淡入 + 轻微上移 8px；exit 反向（淡出 + 下移 4px），形成自然过渡
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: 4 },
      };

  const transition = shouldReduceMotion
    ? { duration: 0 }
    : {
        // 中刚度中阻尼 spring：稳重过渡，避免弹跳过强（规范 6.2 中等元素参数）
        type: 'spring' as const,
        stiffness: 280,
        damping: 30,
        mass: 0.8,
      };

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={location.pathname}
        initial="initial"
        animate="animate"
        exit="exit"
        variants={variants}
        transition={transition}
        style={{ width: '100%', minHeight: '100%' }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

export default PageTransition;
