import React, { useEffect, useState } from 'react';
import { Card, Empty, Spin, Typography, Tooltip, Button, Space } from 'antd';
import { ThunderboltOutlined, ArrowRightOutlined } from '@ant-design/icons';
import { getAttributionSummary } from '@/services/analytics';
import type { AttributionSummaryData } from '@/types/dashboard';

const { Text, Paragraph } = Typography;

interface DataInsightCardProps {
  /**
   * Task 17.3: 数据闭环回传到创作
   * 当用户点击"应用到主题"时，将高表现内容标题回填到文案生成的主题输入框
   */
  onApplyTopic?: (topic: string) => void;
}

/**
 * Task 17.3: 数据驱动建议卡片
 *
 * 设计意图：
 *   打通"数据分析→创作优化"链路，让创作者在文案生成页直接看到：
 *   1. 近期 Top 3 高表现内容（按 ROI 排序）
 *   2. 基于数据的创作建议（如"近期高 ROI 内容集中在 X 主题"）
 *   3. 一键应用高表现内容标题到当前主题，实现数据驱动创作
 *
 * 数据来源：
 *   后端 AttributionService.getOverview() 的 topPerformingContent 字段
 *
 * 设计规范合规：
 *   - 无纯硬色：使用柔和靛青 + 柔和琥珀
 *   - 无 emoji：使用 Ant Design 图标
 *   - 无边框设计：Card 容器轻盈，靠留白与色彩区分层级
 */
const DataInsightCard: React.FC<DataInsightCardProps> = ({ onApplyTopic }) => {
  const [data, setData] = useState<AttributionSummaryData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const result = await getAttributionSummary();
        setData(result.data ?? null);
      } catch {
        setData(null);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  /**
   * 提取 Top 3 高表现内容（按 ROI 倒序）
   * 后端已排序，前端仅截取前 3 条用于展示
   */
  const topContents = (data?.topPerformingContent ?? []).slice(0, 3);

  /**
   * 生成数据驱动的创作建议
   * 基于 Top 内容的共性提炼简单建议文案
   */
  const suggestionText = topContents.length > 0
    ? `近期 Top ${topContents.length} 内容平均 ROI 为 ${(
        topContents.reduce((sum, c) => sum + (c.roi ?? 0), 0) / topContents.length
      ).toFixed(2)}，建议参考高表现内容的选题方向`
    : '暂无足够数据生成建议，请先发布内容并等待数据回传';

  return (
    <Card
      size="small"
      style={{
        marginBottom: 16,
        background: 'var(--card-bg, #F5F3EF)',
        border: '1px solid var(--divider-color, #E8E7E3)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <ThunderboltOutlined style={{ color: 'var(--accent-amber, #e8a838)', fontSize: 16 }} />
        <Text strong style={{ fontSize: 14 }}>
          数据驱动建议
        </Text>
        <Tooltip title="基于归因分析的近期高表现内容，点击可应用到当前主题">
          <Text type="secondary" style={{ fontSize: 11, cursor: 'help' }}>
            (源: 归因分析)
          </Text>
        </Tooltip>
      </div>

      <Spin spinning={loading} size="small">
        {topContents.length > 0 ? (
          <>
            {/* Top 3 高表现内容列表 */}
            <Space direction="vertical" size={8} style={{ width: '100%', marginBottom: 12 }}>
              {topContents.map((item, idx) => (
                <div
                  key={item.contentId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: 'var(--bg-secondary, #F7F8FA)',
                  }}
                >
                  <Space size={8}>
                    <Text
                      strong
                      style={{
                        color:
                          idx === 0
                            ? 'var(--accent-amber, #e8a838)'
                            : 'var(--text-secondary, #6B6A66)',
                        fontSize: 12,
                        minWidth: 18,
                      }}
                    >
                      #{idx + 1}
                    </Text>
                    <Tooltip title={item.title}>
                      <Text
                        ellipsis
                        style={{ maxWidth: 220, fontSize: 13 }}
                      >
                        {item.title || `内容 ${item.contentId.slice(0, 8)}`}
                      </Text>
                    </Tooltip>
                  </Space>
                  <Space size={12}>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      ROI {(item.roi ?? 0).toFixed(2)}
                    </Text>
                    <Button
                      type="link"
                      size="small"
                      icon={<ArrowRightOutlined />}
                      onClick={() => onApplyTopic?.(item.title)}
                      style={{ padding: 0, fontSize: 11 }}
                    >
                      应用
                    </Button>
                  </Space>
                </div>
              ))}
            </Space>

            {/* 建议文案 */}
            <Paragraph
              type="secondary"
              style={{ fontSize: 12, margin: 0, lineHeight: 1.6 }}
            >
              {suggestionText}
            </Paragraph>
          </>
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂无数据洞察"
            style={{ padding: '12px 0' }}
          />
        )}
      </Spin>
    </Card>
  );
};

export default DataInsightCard;
