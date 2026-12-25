/**
 * Tab 6: 反爬基础设施 — 状态展示面板。
 *
 * 设计意图：
 *   - 展示 Cookie 自动化子系统的反爬基础设施配置与运行状态
 *   - 包含 CDP 浏览器控制、代理 IP 池、缓存系统、爬取行为控制四大模块
 *   - 当前为只读展示型面板，配置通过后端 .env 环境变量管理
 *   - 后续可扩展为可编辑面板（通过后端 API 动态修改配置）
 *
 * 配置项来源：
 *   - 后端 base_config.py 中的 COOKIE_AUTO_* 环境变量
 *   - 前端通过 /cookie-bridge/health 端点获取运行状态
 *
 * 信息时效：截至 2026-07-28
 */
import React from 'react';
import { Alert, Badge, Card, Col, Row, Space, Tag, Typography } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import type { BridgeHealth } from './types';

const { Paragraph, Text } = Typography;

interface InfrastructureTabProps {
  bridgeHealth: BridgeHealth | null;
}

const InfrastructureTab: React.FC<InfrastructureTabProps> = ({ bridgeHealth }) => {
  // 反爬基础设施模块定义（静态配置说明）
  const infrastructureModules = [
    {
      key: 'cdp',
      title: 'CDP 浏览器控制',
      description: '通过 Chrome DevTools Protocol 连接用户真实浏览器，反检测能力优于 Playwright 内置 Chromium',
      configItems: [
        { label: '启用 CDP 模式', env: 'COOKIE_AUTO_ENABLE_CDP_MODE', defaultValue: 'true' },
        { label: 'CDP 调试端口', env: 'COOKIE_AUTO_CDP_DEBUG_PORT', defaultValue: '9222' },
        { label: 'CDP 无头模式', env: 'COOKIE_AUTO_CDP_HEADLESS', defaultValue: 'false' },
        { label: '连接已开启浏览器', env: 'COOKIE_AUTO_CDP_CONNECT_EXISTING', defaultValue: 'true' },
        { label: '浏览器启动超时(秒)', env: 'COOKIE_AUTO_BROWSER_LAUNCH_TIMEOUT', defaultValue: '60' },
        { label: '自动关闭浏览器', env: 'COOKIE_AUTO_AUTO_CLOSE_BROWSER', defaultValue: 'true' },
        { label: '自定义浏览器路径', env: 'COOKIE_AUTO_CUSTOM_BROWSER_PATH', defaultValue: '自动探测' },
      ],
      statusColor: 'success' as const,
      statusText: '已集成',
    },
    {
      key: 'proxy',
      title: '代理 IP 池',
      description: '支持快代理/豌豆HTTP/极速HTTP/夕拉/静态代理五种 Provider，具备 IP 轮换、熔断、健康检查能力',
      configItems: [
        { label: '启用代理 IP 池', env: 'COOKIE_AUTO_ENABLE_IP_PROXY', defaultValue: 'false' },
        { label: '代理池规模', env: 'COOKIE_AUTO_IP_PROXY_POOL_COUNT', defaultValue: '2' },
        { label: 'Provider 名称', env: 'COOKIE_AUTO_IP_PROXY_PROVIDER', defaultValue: 'kuaidaili' },
        { label: '快代理 API 密钥', env: 'COOKIE_AUTO_KUAILIDAILI_API_KEY', defaultValue: '需配置' },
        { label: '快代理订单号', env: 'COOKIE_AUTO_KUAILIDAILI_ORDER_ID', defaultValue: '可选' },
        { label: '快代理 API 地址', env: 'COOKIE_AUTO_KUAILIDAILI_API_URL', defaultValue: 'https://dps.kdlapi.com' },
        { label: '豌豆HTTP API 密钥', env: 'COOKIE_AUTO_WANDOU_HTTP_API_KEY', defaultValue: '需配置' },
        { label: '极速HTTP API 密钥', env: 'COOKIE_AUTO_JISHU_HTTP_API_KEY', defaultValue: '可选' },
        { label: '夕拉代理 API 密钥', env: 'COOKIE_AUTO_XILA_API_KEY', defaultValue: '可选' },
        { label: '静态代理 URL', env: 'COOKIE_AUTO_STATIC_PROXY_URL', defaultValue: '可选' },
      ],
      statusColor: 'success' as const,
      statusText: '已集成',
    },
    {
      key: 'cache',
      title: '缓存系统',
      description: '支持本地内存缓存和 Redis 分布式缓存，用于请求去重和响应缓存',
      configItems: [
        { label: '缓存类型', env: 'COOKIE_AUTO_CACHE_TYPE', defaultValue: 'memory' },
        { label: '默认过期时间(秒)', env: 'COOKIE_AUTO_CACHE_DEFAULT_TTL', defaultValue: '3600' },
        { label: '启用请求去重', env: 'COOKIE_AUTO_ENABLE_REQUEST_CACHE', defaultValue: 'true' },
        { label: '请求缓存过期(秒)', env: 'COOKIE_AUTO_REQUEST_CACHE_TTL', defaultValue: '300' },
      ],
      statusColor: 'success' as const,
      statusText: '已集成',
    },
    {
      key: 'crawler',
      title: '爬取行为控制',
      description: '控制爬取范围、并发数、评论爬取、媒体下载等行为参数',
      configItems: [
        { label: '爬取类型', env: 'COOKIE_AUTO_CRAWLER_TYPE', defaultValue: 'search' },
        { label: '最大爬取数', env: 'COOKIE_AUTO_MAX_NOTES_COUNT', defaultValue: '20' },
        { label: '平台并发数', env: 'COOKIE_AUTO_MAX_CONCURRENCY_NUM', defaultValue: '1' },
        { label: '爬取媒体资源', env: 'COOKIE_AUTO_ENABLE_GET_MEDIAS', defaultValue: 'false' },
        { label: '爬取一级评论', env: 'COOKIE_AUTO_ENABLE_GET_COMMENTS', defaultValue: 'true' },
        { label: '单帖评论上限', env: 'COOKIE_AUTO_MAX_COMMENTS_SINGLENOTES', defaultValue: '20' },
        { label: '爬取二级评论', env: 'COOKIE_AUTO_ENABLE_SUB_COMMENTS', defaultValue: 'false' },
        { label: '爬取间隔(秒)', env: 'COOKIE_AUTO_CRAWLER_MAX_SLEEP_SEC', defaultValue: '2' },
        { label: '禁用SSL验证', env: 'COOKIE_AUTO_DISABLE_SSL_VERIFY', defaultValue: 'false' },
      ],
      statusColor: 'success' as const,
      statusText: '已集成',
    },
  ];

  // 滑块验证码处理工具
  const sliderTool = {
    key: 'slider',
    title: '滑块验证码自动处理',
    description: '模拟人类拖动轨迹（缓动函数 + 随机抖动 + 过冲），支持抖音/小红书/B站等平台滑块验证',
    configItems: [
      { label: '缓动函数', env: 'tools/easing.py', defaultValue: 'ease_out_cubic' },
      { label: '轨迹生成器', env: 'tools/slider_util.py', defaultValue: '贝塞尔+分段' },
      { label: '过冲策略', env: 'use_overshoot', defaultValue: 'true' },
      { label: '抖动范围(px)', env: 'jitter_range', defaultValue: '2' },
    ],
    statusColor: 'success' as const,
    statusText: '已集成',
  };

  return (
    <div style={{ padding: '16px 0' }}>
      <Alert
        type="info"
        showIcon
        message="Cookie 自动化子系统的反爬基础设施已全生命周期集成"
        description={
          <span>
            包含 CDP 浏览器控制、代理 IP 池、缓存系统、爬取行为控制、滑块验证码处理五大模块。
            配置通过后端 <Text code>.env</Text> 环境变量管理（<Text code>COOKIE_AUTO_*</Text> 前缀），
            修改后需重启 Python 子系统生效。
            {bridgeHealth && (
              <span style={{ marginLeft: 8 }}>
                当前子系统状态：
                <Tag color={bridgeHealth.success ? 'success' : 'error'} style={{ marginLeft: 4 }}>
                  {bridgeHealth.success ? '运行中' : '不可用'}
                </Tag>
                {bridgeHealth.version && <Tag>版本 {bridgeHealth.version}</Tag>}
                {bridgeHealth.uptime && (
                  <Tag>运行时长 {Math.floor(bridgeHealth.uptime / 60)} 分钟</Tag>
                )}
              </span>
            )}
          </span>
        }
        style={{ marginBottom: 16 }}
      />

      <Row gutter={[16, 16]}>
        {infrastructureModules.map((mod) => (
          <Col xs={24} lg={12} key={mod.key}>
            <Card
              size="small"
              title={
                <Space>
                  <Badge status={mod.statusColor} />
                  <Text strong>{mod.title}</Text>
                  <Tag color={mod.statusColor} style={{ marginLeft: 'auto' }}>{mod.statusText}</Tag>
                </Space>
              }
              style={{ height: '100%' }}
            >
              <Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 12 }}>
                {mod.description}
              </Paragraph>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 6 }}>
                {mod.configItems.map((item) => (
                  <div
                    key={item.env}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '4px 0',
                      borderBottom: '1px solid rgba(0,0,0,0.04)',
                    }}
                  >
                    <Space size={4}>
                      <Text style={{ fontSize: 12 }}>{item.label}</Text>
                      <Text code style={{ fontSize: 11 }}>{item.env}</Text>
                    </Space>
                    <Text type="secondary" style={{ fontSize: 12 }}>{item.defaultValue}</Text>
                  </div>
                ))}
              </div>
            </Card>
          </Col>
        ))}

        {/* 滑块验证码处理 */}
        <Col xs={24} lg={12} key={sliderTool.key}>
          <Card
            size="small"
            title={
              <Space>
                <Badge status={sliderTool.statusColor} />
                <Text strong>{sliderTool.title}</Text>
                <Tag color={sliderTool.statusColor} style={{ marginLeft: 'auto' }}>{sliderTool.statusText}</Tag>
              </Space>
            }
            style={{ height: '100%' }}
          >
            <Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 12 }}>
              {sliderTool.description}
            </Paragraph>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 6 }}>
              {sliderTool.configItems.map((item) => (
                <div
                  key={item.env}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '4px 0',
                    borderBottom: '1px solid rgba(0,0,0,0.04)',
                  }}
                >
                  <Space size={4}>
                    <Text style={{ fontSize: 12 }}>{item.label}</Text>
                    <Text code style={{ fontSize: 11 }}>{item.env}</Text>
                  </Space>
                  <Text type="secondary" style={{ fontSize: 12 }}>{item.defaultValue}</Text>
                </div>
              ))}
            </div>
          </Card>
        </Col>

        {/* 双轨架构说明 */}
        <Col xs={24} key="dual-track">
          <Card
            size="small"
            title={
              <Space>
                <ThunderboltOutlined style={{ color: '#1677ff' }} />
                <Text strong>双轨并行核心架构</Text>
              </Space>
            }
          >
            <Paragraph style={{ fontSize: 13, marginBottom: 8 }}>
              <Text strong>OAuth 主通道</Text> + <Text strong>Cookie 自动化并行核心</Text>，
              实现矩阵账号管理的全自动化。Cookie 子系统不仅作为 OAuth 失败的降级通道，
              更作为 OAuth 能力边界外操作（竞品数据爬取、评论详情提取等）的主通道。
            </Paragraph>
            <Row gutter={16}>
              <Col xs={24} md={8}>
                <Card size="small" type="inner" title="智能降级策略" style={{ marginBottom: 8 }}>
                  <Text style={{ fontSize: 12 }}>
                    OAuth 失败 → 1次重试 → Cookie 降级；OAuth 能力缺口 → 直接使用 Cookie
                  </Text>
                </Card>
              </Col>
              <Col xs={24} md={8}>
                <Card size="small" type="inner" title="数据校准机制" style={{ marginBottom: 8 }}>
                  <Text style={{ fontSize: 12 }}>
                    高频（24h内每小时）+ 低频（24h后每日）双轨验证，20% 差异阈值告警
                  </Text>
                </Card>
              </Col>
              <Col xs={24} md={8}>
                <Card size="small" type="inner" title="熔断与重试" style={{ marginBottom: 8 }}>
                  <Text style={{ fontSize: 12 }}>
                    5次失败触发熔断，60秒冷却，指数退避重试策略
                  </Text>
                </Card>
              </Col>
            </Row>
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default InfrastructureTab;