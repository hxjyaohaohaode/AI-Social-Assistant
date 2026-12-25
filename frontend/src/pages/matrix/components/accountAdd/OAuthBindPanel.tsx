import React from 'react';
import { Form, Select, Button, Alert, Steps, Result, Tooltip } from 'antd';
import { LinkOutlined, CheckCircleFilled, LoadingOutlined, WarningOutlined } from '@ant-design/icons';
import type { Platform } from '@/types/account';
import { platformLabels, platformGuides, platformOptions } from './constants';
import type { AccountAddModalProps, OAuthStep } from './constants';
import { useOAuthBindFlow } from './useOAuthBindFlow';
import { usePlatformCapability, isCapabilityDisabled } from '@/hooks/useCapabilities';
import { unavailableText } from '@/services/capabilities';
import CookieBindForm from './CookieBindForm';

/**
 * 平台授权绑定面板（"平台授权绑定（推荐）"标签页内容）。
 *
 * 通过 useOAuthBindFlow Hook 封装授权流程逻辑，本组件只负责视图渲染：
 * 1. 顶部说明 + 平台选择
 * 2. 错误提示（可跳转系统设置）
 * 3. 平台引导文案
 * 4. 条件渲染：Cookie 绑定表单 / 绑定成功结果 / OAuth 流程控制
 *
 * Task 2.1: 依据后端能力注册表对 OAuth 未开放平台（如视频号）在渲染层
 * 禁用授权按钮并提示原因，提供 Cookie 绑定替代入口，替代点击后 501。
 */
const OAuthBindPanel: React.FC<AccountAddModalProps> = (props) => {
  const flow = useOAuthBindFlow(props);
  const { oauthPlatform, oauthStep, cookieMode } = flow;
  // Task 2.1: 当前所选平台的 OAuth 能力声明（能力表缺失时不禁用，保持原有行为）
  const oauthCapability = usePlatformCapability(oauthPlatform, 'oauth');
  const oauthDisabled = isCapabilityDisabled(oauthCapability);
  const oauthDisabledReason = unavailableText(oauthCapability);

  return (
    <div>
      <Alert
        message="通过平台官方OAuth授权，安全绑定您的账号"
        description="支持同时绑定多个平台、每个平台多个账号。授权后系统将自动获取粉丝数据、内容数据，并支持内容发布功能。"
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
      />

      <Form layout="vertical" style={{ marginBottom: 16 }}>
        <Form.Item label="选择平台">
          <Select
            value={oauthPlatform}
            onChange={flow.handlePlatformChange}
            options={platformOptions}
          />
        </Form.Item>
      </Form>

      {oauthErrorTruthy(flow.oauthError) && (
        <OAuthErrorAlert
          error={flow.oauthError}
          onClose={flow.clearError}
          onGoToSettings={flow.goToSettings}
        />
      )}

      <Alert
        type="info"
        message={`${platformLabels[oauthPlatform]}绑定说明`}
        description={platformGuides[oauthPlatform]}
        showIcon
        style={{ marginBottom: 16 }}
      />

      {cookieMode ? (
        <CookieBindForm
          platform={oauthPlatform}
          onSuccess={flow.handleCookieSuccess}
          onCancel={flow.handleCookieCancel}
        />
      ) : oauthStep === 3 ? (
        <OAuthSuccessResult platform={oauthPlatform} onClose={flow.handleClose} />
      ) : (
        <OAuthFlowControl
          oauthStep={oauthStep}
          oauthLoading={flow.oauthLoading}
          oauthPlatform={oauthPlatform}
          onOAuthBind={flow.handleOAuthBind}
          oauthDisabled={oauthDisabled}
          oauthDisabledReason={oauthDisabledReason}
          onUseCookieBind={flow.enterCookieMode}
        />
      )}
    </div>
  );
}

/** 判断错误信息是否非空（提取为函数避免在 JSX 中写 falsy 判断） */
function oauthErrorTruthy(error: string): boolean {
  return Boolean(error);
}

/** 授权异常提示，含可选的"前往系统设置"快捷链接 */
const OAuthErrorAlert: React.FC<{
  error: string;
  onClose: () => void;
  onGoToSettings: () => void;
}> = ({ error, onClose, onGoToSettings }) => (
  <Alert
    type="error"
    message="授权异常"
    description={
      <div>
        <pre style={{ whiteSpace: 'pre-wrap', margin: '0 0 8px 0', fontSize: 12 }}>{error}</pre>
        {error.includes('未配置') && (
          <Button
            type="link"
            size="small"
            style={{ padding: 0, fontSize: 12 }}
            onClick={onGoToSettings}
          >
            前往「系统设置 → 平台集成」配置密钥 →
          </Button>
        )}
      </div>
    }
    showIcon
    closable
    onClose={onClose}
    style={{ marginBottom: 16 }}
  />
);

/** OAuth 绑定成功后的结果展示 */
const OAuthSuccessResult: React.FC<{ platform: Platform; onClose: () => void }> = ({
  platform,
  onClose,
}) => (
  <Result
    status="success"
    title={`${platformLabels[platform]}账号绑定成功！`}
    subTitle="授权数据同步中，即将刷新账号列表..."
    extra={
      <Button type="primary" onClick={onClose}>
        关闭
      </Button>
    }
  />
);

/** OAuth 流程控制区：步骤指示 + 主操作按钮 + 提示文案 */
const OAuthFlowControl: React.FC<{
  oauthStep: OAuthStep;
  oauthLoading: boolean;
  oauthPlatform: Platform;
  onOAuthBind: () => void;
  /** Task 2.1: OAuth 能力未开放时禁用主按钮 */
  oauthDisabled: boolean;
  /** Task 2.1: 禁用原因文案（"该能力暂未开放（…）"） */
  oauthDisabledReason: string | null;
  /** Task 2.1: 禁用时的 Cookie 绑定替代入口 */
  onUseCookieBind: () => void;
}> = ({ oauthStep, oauthLoading, oauthPlatform, onOAuthBind, oauthDisabled, oauthDisabledReason, onUseCookieBind }) => {
  const primaryButtonText = getPrimaryButtonText(oauthStep, oauthPlatform);

  return (
    <div>
      {oauthStep > 0 && (
        <Steps
          current={1}
          size="small"
          status={oauthStep === 2 ? 'process' : 'wait'}
          style={{ marginBottom: 16 }}
          items={[
            { title: '发起授权', status: 'finish' },
            {
              title: '扫码确认',
              icon: oauthStep === 2 ? <LoadingOutlined /> : undefined,
              status: oauthStep === 2 ? 'process' : 'wait',
            },
            { title: '绑定完成', status: 'wait' },
          ]}
        />
      )}

      {oauthDisabled && (
        <Alert
          type="warning"
          showIcon
          message={oauthDisabledReason ?? '该能力暂未开放'}
          description="该平台可改用 Cookie 绑定方式完成账号接入，绑定后即可参与内容发布。"
          style={{ marginBottom: 16 }}
        />
      )}

      <Tooltip title={oauthDisabled ? oauthDisabledReason : undefined}>
        <Button
          type="primary"
          block
          size="large"
          icon={React.createElement(LinkOutlined)}
          loading={oauthLoading}
          onClick={onOAuthBind}
          disabled={oauthStep === 2 || oauthDisabled}
        >
          {oauthStep === 3 ? (
            <span>
              <CheckCircleFilled style={{ marginRight: 4 }} />
              绑定完成
            </span>
          ) : (
            primaryButtonText
          )}
        </Button>
      </Tooltip>

      {oauthDisabled && (
        <Button block size="large" style={{ marginTop: 12 }} onClick={onUseCookieBind}>
          改用 Cookie 绑定该平台账号
        </Button>
      )}

      {oauthStep === 2 && (
        <div style={{ marginTop: 12, fontSize: 12, color: '#faad14', textAlign: 'center' }}>
          <WarningOutlined style={{ marginRight: 4 }} />
          请勿关闭弹窗，扫码授权完成后将自动跳转
        </div>
      )}

      <div style={{ marginTop: 12, fontSize: 12, color: 'var(--text-tertiary)', textAlign: 'center' }}>
        授权前请确保已在「系统设置 → API密钥」中配置对应平台的API密钥
      </div>
    </div>
  );
};

/** 根据当前步骤返回主按钮文案 */
function getPrimaryButtonText(oauthStep: OAuthStep, platform: Platform): string {
  switch (oauthStep) {
    case 0:
      return `前往${platformLabels[platform]}授权绑定`;
    case 1:
      return '正在发起授权...';
    case 2:
      return '请在弹窗中扫码完成授权';
    default:
      return '';
  }
}

export default OAuthBindPanel;
