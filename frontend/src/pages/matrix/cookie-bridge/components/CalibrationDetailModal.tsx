/**
 * 校准记录详情弹窗 — OAuth vs Cookie 校准结果与差异明细（按字段）。
 */
import React from 'react';
import { Alert, Button, Col, Modal, Row, Table, Tag, Typography } from 'antd';
import type { CalibrationRecord } from '@/services/cookie-bridge';
import { ensureDiffDetails } from '@/utils/schema-guard';
import {
  CALIBRATION_STATUS_COLOR,
  CALIBRATION_STATUS_LABEL,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
} from '../constants';

const { Text, Title } = Typography;

interface CalibrationDetailModalProps {
  open: boolean;
  record: CalibrationRecord | null;
  onClose: () => void;
}

const CalibrationDetailModal: React.FC<CalibrationDetailModalProps> = ({ open, record, onClose }) => {
  return (
    <Modal
      title="校准记录详情"
      open={open}
      onCancel={onClose}
      footer={[<Button key="close" onClick={onClose}>关闭</Button>]}
      width={720}
    >
      {record && (
        <div>
          <Row gutter={[16, 12]}>
            <Col span={12}>
              <Text type="secondary">校准状态：</Text>
              <Tag color={CALIBRATION_STATUS_COLOR[record.status]}>
                {CALIBRATION_STATUS_LABEL[record.status]}
              </Tag>
            </Col>
            <Col span={12}>
              <Text type="secondary">平台 / 账号：</Text>
              <Tag color={PLATFORM_COLOR[record.platform]}>
                {PLATFORM_LABEL[record.platform]}
              </Tag>
              <Text strong>{record.accountName}</Text>
            </Col>
            <Col span={12}>
              <Text type="secondary">最大差异：</Text>
              <Text type={Number(record.maxDiffPct) > Number(record.diffThreshold) ? 'danger' : undefined}>
                {Number(record.maxDiffPct).toFixed(2)}%
              </Text>
            </Col>
            <Col span={12}>
              <Text type="secondary">差异阈值：</Text>
              <Text>{Number(record.diffThreshold).toFixed(0)}%</Text>
            </Col>
            <Col span={12}>
              <Text type="secondary">告警触发：</Text>
              <Tag color={record.alertTriggered ? 'error' : 'default'}>
                {record.alertTriggered ? '已告警' : '未告警'}
              </Tag>
            </Col>
            <Col span={12}>
              <Text type="secondary">校准耗时：</Text>
              <Text>{record.durationMs !== null ? `${record.durationMs}ms` : '-'}</Text>
            </Col>
            <Col span={24}>
              <Text type="secondary">平台内容 ID：</Text>
              <Text code>{record.platformContentId || '-'}</Text>
            </Col>
            <Col span={24}>
              <Text type="secondary">发布记录 ID：</Text>
              <Text code>{record.publishRecordId}</Text>
            </Col>
            {record.errorMessage && (
              <Col span={24}>
                <Alert type="error" message="错误信息" description={record.errorMessage} showIcon />
              </Col>
            )}
            {record.diffDetails && (
              <Col span={24}>
                <Title level={5}>差异详情（按字段）</Title>
                <Table
                  size="small"
                  pagination={false}
                  dataSource={Object.entries(ensureDiffDetails<{ oauth: number; cookie: number; diff_pct: number }>(record.diffDetails)).map(([field, info]) => ({
                    key: field,
                    field,
                    oauth: info.oauth,
                    cookie: info.cookie,
                    diffPct: info.diff_pct,
                  }))}
                  columns={[
                    { title: '字段', dataIndex: 'field', key: 'field' },
                    { title: 'OAuth', dataIndex: 'oauth', key: 'oauth' },
                    { title: 'Cookie', dataIndex: 'cookie', key: 'cookie' },
                    {
                      title: '差异 %',
                      dataIndex: 'diffPct',
                      key: 'diffPct',
                      render: (v: number) => (
                        <Tag color={Math.abs(v) > Number(record.diffThreshold) ? 'error' : 'success'}>
                          {v.toFixed(2)}%
                        </Tag>
                      ),
                    },
                  ]}
                />
              </Col>
            )}
          </Row>
        </div>
      )}
    </Modal>
  );
};

export default CalibrationDetailModal;