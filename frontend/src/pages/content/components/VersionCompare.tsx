import React, { useState } from 'react';
import { Card, Select, Row, Col, Typography, Divider, Empty } from 'antd';
import { DiffOutlined } from '@ant-design/icons';
import type { ContentVersion } from '@/types/content';

const { Text, Paragraph } = Typography;

interface VersionCompareProps {
  versions: ContentVersion[];
  /** 当前版本号（来自 Content.version，可选；缺省时取 versions 中最大值） */
  currentVersion?: number;
}

/**
 * 版本对比组件
 * 设计意图：左右两列并排展示同一内容的两个历史版本，支持通过下拉框切换对比基准。
 * 字段对齐：版本号读取 versionNumber（后端 version_number 列），变更说明读取 changeSummary。
 */
const VersionCompare: React.FC<VersionCompareProps> = ({ versions, currentVersion }) => {
  // 数学计算：当前版本号缺省时，取 versions 中最大的 versionNumber 作为基线
  const resolvedCurrent = currentVersion ?? (versions.length > 0
    ? versions.reduce((max, v) => Math.max(max, v.versionNumber), 0)
    : 0);

  const [leftVersion, setLeftVersion] = useState<number>(Math.max(0, resolvedCurrent - 1));
  const [rightVersion, setRightVersion] = useState<number>(resolvedCurrent);

  const leftData = versions.find((v) => v.versionNumber === leftVersion);
  const rightData = versions.find((v) => v.versionNumber === rightVersion);

  const versionOptions = versions
    .slice()
    .sort((a, b) => a.versionNumber - b.versionNumber)
    .map((v) => ({
      value: v.versionNumber,
      label: `v${v.versionNumber}`,
    }));

  if (versions.length === 0) {
    return <Empty description="暂无版本历史" />;
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 16 }}>
        <Select value={leftVersion} onChange={setLeftVersion} options={versionOptions} style={{ width: 120 }} />
        <DiffOutlined style={{ fontSize: 20, color: 'var(--primary-color)' }} />
        <Select value={rightVersion} onChange={setRightVersion} options={versionOptions} style={{ width: 120 }} />
      </div>
      <Row gutter={16}>
        <Col span={12}>
          <Card size="small" title={leftData ? `v${leftData.versionNumber}${leftData.changeSummary ? ' - ' + leftData.changeSummary : ''}` : '无数据'}>
            {leftData ? (
              <>
                <Text strong>标题：</Text>
                <Paragraph>{leftData.title || '-'}</Paragraph>
                <Divider style={{ margin: '8px 0' }} />
                <Text strong>正文：</Text>
                <Paragraph ellipsis={{ rows: 10, expandable: true }}>{leftData.body || '-'}</Paragraph>
              </>
            ) : (
              <Text type="secondary">选择版本查看</Text>
            )}
          </Card>
        </Col>
        <Col span={12}>
          <Card size="small" title={rightData ? `v${rightData.versionNumber}${rightData.changeSummary ? ' - ' + rightData.changeSummary : ''}` : '无数据'}>
            {rightData ? (
              <>
                <Text strong>标题：</Text>
                <Paragraph>{rightData.title || '-'}</Paragraph>
                <Divider style={{ margin: '8px 0' }} />
                <Text strong>正文：</Text>
                <Paragraph ellipsis={{ rows: 10, expandable: true }}>{rightData.body || '-'}</Paragraph>
              </>
            ) : (
              <Text type="secondary">选择版本查看</Text>
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default VersionCompare;
