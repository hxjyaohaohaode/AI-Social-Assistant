/**
 * Cookie 记录详情弹窗 — 只读展示单条 CookieRecord 的完整字段。
 */
import React from 'react';
import { Badge, Button, Col, Modal, Row, Tag, Typography } from 'antd';
import type { CookieRecord } from '@/services/cookie-bridge';
import { safeDateText } from '@/utils/schema-guard';
import {
  COOKIE_STATUS_COLOR,
  COOKIE_STATUS_LABEL,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
} from '../constants';

const { Paragraph, Text } = Typography;

interface CookieDetailModalProps {
  open: boolean;
  cookie: CookieRecord | null;
  onClose: () => void;
}

const CookieDetailModal: React.FC<CookieDetailModalProps> = ({ open, cookie, onClose }) => {
  return (
    <Modal
      title="Cookie 记录详情"
      open={open}
      onCancel={onClose}
      footer={[<Button key="close" onClick={onClose}>关闭</Button>]}
      width={640}
    >
      {cookie && (
        <div>
          <Row gutter={[16, 12]}>
            <Col span={12}>
              <Text type="secondary">平台：</Text>
              <Tag color={PLATFORM_COLOR[cookie.platform]}>
                {PLATFORM_LABEL[cookie.platform]}
              </Tag>
            </Col>
            <Col span={12}>
              <Text type="secondary">账号：</Text>
              <Text strong>{cookie.accountName}</Text>
            </Col>
            <Col span={12}>
              <Text type="secondary">状态：</Text>
              <Badge
                status={COOKIE_STATUS_COLOR[cookie.status] as 'success' | 'error' | 'default' | 'warning'}
                text={COOKIE_STATUS_LABEL[cookie.status]}
              />
            </Col>
            <Col span={12}>
              <Text type="secondary">登录方式：</Text>
              <Tag>{cookie.loginMethod === 'qr_code' ? '扫码' : cookie.loginMethod === 'manual' ? '手动' : '导入'}</Tag>
            </Col>
            <Col span={12}>
              <Text type="secondary">最近检测：</Text>
              <Text>{cookie.lastCheckAt ? safeDateText(cookie.lastCheckAt) : '-'}</Text>
            </Col>
            <Col span={12}>
              <Text type="secondary">过期时间：</Text>
              <Text>{cookie.expiresAt ? safeDateText(cookie.expiresAt) : '-'}</Text>
            </Col>
            <Col span={12}>
              <Text type="secondary">检测次数：</Text>
              <Text>{cookie.checkCount}</Text>
            </Col>
            <Col span={12}>
              <Text type="secondary">连续失败：</Text>
              <Text type={cookie.failCount > 0 ? 'danger' : undefined}>{cookie.failCount}</Text>
            </Col>
            <Col span={24}>
              <Text type="secondary">最近错误：</Text>
              <Paragraph style={{ marginTop: 4 }}>
                {cookie.lastCheckError || '无'}
              </Paragraph>
            </Col>
            <Col span={24}>
              <Text type="secondary">记录 ID：</Text>
              <Text code style={{ fontSize: 11 }}>{cookie.id}</Text>
            </Col>
            <Col span={24}>
              <Text type="secondary">平台账号 ID：</Text>
              <Text code style={{ fontSize: 11 }}>{cookie.platformAccountId || '未关联'}</Text>
            </Col>
            <Col span={12}>
              <Text type="secondary">创建时间：</Text>
              <Text>{safeDateText(cookie.createdAt)}</Text>
            </Col>
            <Col span={12}>
              <Text type="secondary">更新时间：</Text>
              <Text>{safeDateText(cookie.updatedAt)}</Text>
            </Col>
          </Row>
        </div>
      )}
    </Modal>
  );
};

export default CookieDetailModal;