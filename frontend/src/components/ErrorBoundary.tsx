import React from 'react';
import { Button, Result } from 'antd';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * 全局错误边界组件
 *
 * 设计意图：
 *   1. 捕获子组件树的渲染错误，避免整个应用白屏
 *   2. 显示友好的降级 UI，提供"重试 / 刷新页面 / 返回首页"操作
 *   3. 通过 componentDidCatch 记录错误日志，便于排障
 *   4. 双层保护：app.tsx 的 rootContainer 与 layouts/index.tsx 均包裹本组件
 *      - layouts 层捕获路由组件渲染错误（内层优先触发）
 *      - rootContainer 层捕获布局/主题/全局组件错误
 *
 * 注意：错误边界无法捕获事件处理器、异步代码、SSR 错误。
 * 异步错误由 utils/request-error-handler 与 window.onerror 共同处理。
 */
class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    // 在渲染阶段触发：更新 state 以渲染降级 UI
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    // 在提交阶段触发：记录错误日志（结构化输出，便于排障）
    // eslint-disable-next-line no-console
    console.error('[ErrorBoundary]', error.message, errorInfo.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  handleReload = () => {
    window.location.reload();
  };

  handleGoHome = () => {
    window.location.href = '/dashboard';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
          <Result
            status="error"
            title="页面出现错误"
            subTitle="抱歉，页面渲染时发生了意外错误。请尝试刷新页面或返回首页。"
            extra={[
              <Button type="primary" key="retry" onClick={this.handleReset}>
                重试
              </Button>,
              <Button key="reload" onClick={this.handleReload}>
                刷新页面
              </Button>,
              <Button key="home" onClick={this.handleGoHome}>
                返回首页
              </Button>,
            ]}
          />
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
