import React, { useState } from 'react';
import { Form, Input, Button, App } from 'antd';
import { UserOutlined, LockOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useReducedMotion } from 'motion/react';
import { useAuthStore } from '@/store/useAuthStore';
import type { AppInitialState } from '@/access';
import TypeWriter from '@/components/TypeWriter';
import Lightfall from '@/components/Lightfall';
import { TextPressure } from '@/components/TextPressure';
import { neutral } from '@/theme/tokens';
import './login.less';

/**
 * P1-08: useModel 类型补丁(与 HeaderBar.tsx 一致)
 *
 * Umi Max 类型定义缺陷: @umijs/max 的 d.ts 通过 @@/exports 别名重导出 useModel,
 * 但 tsconfig 无法静态解析该别名,导致 TypeScript 认为 @umijs/max 未导出 useModel。
 * 运行时 useModel 由 .umi/plugin-model 注入,确实可用。
 *
 * 来源: node_modules/umi/index.d.ts:2, src/.umi/exports.ts:9
 * 信息时效: 截至 2026-07-30, @umijs/max 4.6.83
 */
type SetInitialStateUpdater = (
  prev: AppInitialState | undefined,
) => AppInitialState;
interface InitialStateModel {
  initialState: AppInitialState | undefined;
  setInitialState: (updater: SetInitialStateUpdater) => void;
  loading: boolean;
}
// @ts-ignore — Umi Max d.ts 未静态导出 useModel(见上方注释),运行时由 Umi 注入
import { useModel } from '@umijs/max';

/**
 * 流星登录界面 —— 浅色主题
 *
 * 设计要点（依据《界面设计规范.md》）：
 * 1. 浅色基底：#FAF9F7 → #F5F3EF 微渐变（禁止纯白）
 * 2. MATRIX 作为全屏背景层：宽度与视口一致，作为视觉锚点而非品牌区子元素
 * 3. 登录/注册卡片水平垂直双居中：作为前景焦点
 * 4. 玻璃质感卡片：半透明 + 模糊，与流星光点背景深度融合
 * 5. 无边框输入框：极简扁平，背景色差异定义边界
 * 6. Spring 入场动画：标题 → 卡片错峰展开
 * 7. 可访问性：prefers-reduced-motion 降级为静态画面
 */
const LoginPage: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { message } = App.useApp();
  const login = useAuthStore((s) => s.login);
  // P1-08: 登录成功后同步 initialState,确保 access.ts 路由守卫立即可用
  // 类型断言补充 useModel 返回值类型(见文件顶部 useModel 类型补丁注释)
  const { setInitialState } = useModel('@@initialState') as unknown as InitialStateModel;
  const prefersReducedMotion = useReducedMotion() ?? false;

  const onLoginFinish = async (values: { username: string; password: string }) => {
    setLoading(true);
    try {
      await login(values.username, values.password);
      // P1-08: 同步 initialState.currentUser,使 access.ts 路由守卫能立即识别新登录用户
      const user = useAuthStore.getState().user;
      await setInitialState((s) => ({ ...s, currentUser: user }));
      message.success('登录成功');
      navigate('/dashboard', { replace: true });
    } catch (err: unknown) {
      const errorMsg =
        err instanceof Error ? err.message : '登录失败，请检查用户名和密码';
      message.error(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="lightfall-login">
      {/* 背景层 1：Lightfall 光点画布 */}
      <div className="lightfall-login__bg">
        <Lightfall
          paused={prefersReducedMotion}
          // 调优：原默认值导致中心强光晕与过大鼠标光圈
          backgroundGlow={0.008}
          mouseStrength={0.12}
          mouseRadius={0.22}
          opacity={0.18}
        />
      </div>

      {/* 背景层 2：MATRIX 可变字体标题 —— 全屏铺满，作为视觉背景锚点 */}
      <div className="lightfall-login__matrix-bg" aria-hidden="true">
        <TextPressure
          text="MATRIX"
          flex
          stroke
          textColor="rgba(26, 26, 30, 0.12)"
          strokeColor="rgba(74, 111, 165, 0.10)"
          minFontSize={120}
        />
      </div>

      {/* 前景层：登录/注册卡片 —— 水平垂直双居中 */}
      <div className="lightfall-login__content">
        <div className="lightfall-login__brand">
          <h1 className="lightfall-login__title">
            <TypeWriter text="顺势而为AI矩阵" speed={50} />
          </h1>
          <p className="lightfall-login__subtitle">
            <TypeWriter text="智能体运营平台" speed={30} delay={400} />
          </p>
        </div>

        <div className="lightfall-login__card">
          <Form
            name="login"
            size="large"
            onFinish={onLoginFinish}
            autoComplete="off"
          >
            <Form.Item name="username" rules={[{ required: true, message: '请输入用户名' }]}>
              <Input prefix={React.createElement(UserOutlined)} placeholder="用户名" />
            </Form.Item>
            <Form.Item name="password" rules={[{ required: true, message: '请输入密码' }]}>
              <Input.Password prefix={React.createElement(LockOutlined)} placeholder="密码" />
            </Form.Item>
            <Form.Item>
              <Button type="primary" htmlType="submit" block loading={loading}>
                登录
              </Button>
            </Form.Item>
          </Form>

          <div className="lightfall-login__hint" style={{ marginTop: 12, fontSize: 12, color: neutral.n400, textAlign: 'center' }}>
            账号由管理员统一开通，暂不开放自助注册
          </div>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
