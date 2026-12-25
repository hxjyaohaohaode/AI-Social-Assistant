import React, { useState } from 'react';
import {
  Card, Row, Col, Button, Input, Select, InputNumber, Spin, Steps, Tag, Typography, Space, List, App,
} from 'antd';
import { ThunderboltOutlined, CopyOutlined } from '@ant-design/icons';
import { analyzeViralContent, generateViralVariants } from '@/services/topic-planner';
import type { ViralAnalysis, ViralVariant } from '@/types/mixcut';
import TypeWriter from '@/components/TypeWriter';

const { Paragraph, Text } = Typography;

const platformOptions = [
  { value: 'douyin', label: '抖音' },
  { value: 'xiaohongshu', label: '小红书' },
  { value: 'wechat_channel', label: '视频号' },
];

const StructureCard: React.FC<{ label: string; content: string; color: string }> = ({ label, content, color }) => (
  <Card size="small" style={{ borderLeft: `3px solid ${color}` }}>
    <Text strong style={{ color }}>{label}</Text>
    <Paragraph style={{ marginTop: 4, marginBottom: 0, color: 'var(--text-color)' }}>{content}</Paragraph>
  </Card>
);

const ViralReplicatorPage: React.FC = () => {
  const { message } = App.useApp();

  const [url, setUrl] = useState('');
  // analyze 表单的 platform（与后端 AnalyzeViralDto.platform 对齐，必填）
  const [analyzePlatform, setAnalyzePlatform] = useState('douyin');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<ViralAnalysis | null>(null);

  const [genCount, setGenCount] = useState(3);
  const [generating, setGenerating] = useState(false);
  const [variants, setVariants] = useState<ViralVariant[]>([]);

  const handleAnalyze = async () => {
    if (!url.trim()) {
      message.warning('请输入竞品链接');
      return;
    }
    setAnalyzing(true);
    setAnalysis(null);
    setVariants([]);
    try {
      // 修复：原传 { url } 会被后端 class-validator 拒绝（缺 sourceUrl/platform）
      // 现传 { sourceUrl, platform } 与 AnalyzeViralDto 对齐
      const result = await analyzeViralContent({
        sourceUrl: url.trim(),
        platform: analyzePlatform,
      });
      setAnalysis(result.data);
      message.success('爆款拆解完成');
    } catch {
      message.error('拆解失败，请检查链接后重试');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGenerate = async () => {
    if (!analysis) return;
    setGenerating(true);
    try {
      // 后端 GenerateVariantsDto 只接收 analysisId/productInfo/variantCount
      // 修复：原传 platform/count 与后端不对齐，改为 variantCount
      const result = await generateViralVariants({
        analysisId: analysis.id,
        variantCount: genCount,
      });
      // 后端返回 ViralAnalysisEntity（含 variants 数组），从 variants 字段读取
      const newVariants = result.data.variants ?? [];
      setVariants(newVariants);
      message.success(`已生成 ${newVariants.length} 条变体`);
    } catch {
      message.error('生成变体失败');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="page-container">
      <Card title={<TypeWriter text="爆款复刻" speed={50} />} style={{ marginBottom: 16 }}>
        <Space.Compact style={{ width: '100%' }}>
          <Input
            placeholder="输入竞品内容链接（抖音/小红书/视频号）"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            size="large"
            onPressEnter={handleAnalyze}
          />
          <Select
            value={analyzePlatform}
            onChange={setAnalyzePlatform}
            options={platformOptions}
            size="large"
            style={{ minWidth: 120 }}
          />
          <Button
            type="primary"
            size="large"
            icon={<ThunderboltOutlined />}
            loading={analyzing}
            onClick={handleAnalyze}
          >
            拆解爆款
          </Button>
        </Space.Compact>
      </Card>

      {analyzing && (
        <Card style={{ marginBottom: 16 }}>
          <div style={{ textAlign: 'center', padding: 40 }}>
            <Spin size="large" />
            <div style={{ marginTop: 12, color: 'var(--text-secondary)' }}>AI正在拆解爆款内容结构...</div>
          </div>
        </Card>
      )}

      {analysis && (
        <>
          <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
            <Col xs={24} md={12}>
              <Card title={<TypeWriter text="内容结构图" speed={50} delay={200} />} size="small">
                <Steps
                  direction="vertical"
                  size="small"
                  current={4}
                  items={[
                    {
                      title: <StructureCard label="Hook（钩子）" content={analysis.structure.hook} color="var(--primary-color)" />,
                    },
                    {
                      title: <StructureCard label="痛点" content={analysis.structure.painPoint} color="var(--error-color)" />,
                    },
                    {
                      title: <StructureCard label="方案" content={analysis.structure.solution} color="var(--success-color)" />,
                    },
                    {
                      title: <StructureCard label="CTA（行动号召）" content={analysis.structure.cta} color="var(--warning-color)" />,
                    },
                  ]}
                />
              </Card>
            </Col>
            <Col xs={24} md={12}>
              <Card title={<TypeWriter text="风格特征" speed={50} delay={400} />} size="small" style={{ marginBottom: 16 }}>
                <Row gutter={[8, 8]}>
                  <Col span={8}><Tag color="blue">视觉风格：{analysis.style.visualStyle}</Tag></Col>
                  <Col span={8}><Tag color="green">语气：{analysis.style.tone}</Tag></Col>
                  <Col span={8}><Tag color="orange">节奏：{analysis.style.pace}</Tag></Col>
                </Row>
              </Card>
              <Card title={<TypeWriter text="话题标签" speed={50} delay={600} />} size="small">
                <Space wrap>
                  {(analysis.hashtags ?? []).map((tag) => (
                    <Tag key={tag} color="blue">#{tag}</Tag>
                  ))}
                </Space>
              </Card>
            </Col>
          </Row>

          <Card
            title={<TypeWriter text="生成变体" speed={50} delay={1000} />}
            extra={
              <Space wrap>
                <InputNumber min={1} max={10} value={genCount} onChange={(v) => setGenCount(v ?? 1)} />
                <Button type="primary" icon={<CopyOutlined />} loading={generating} onClick={handleGenerate}>
                  生成变体
                </Button>
              </Space>
            }
          >
            {variants.length === 0 && !generating && (
              <div className="empty-state-text" style={{ textAlign: 'center', padding: 40 }}>
                点击&quot;生成变体&quot;基于拆解结果创作新内容
              </div>
            )}
            {generating && (
              <div style={{ textAlign: 'center', padding: 40 }}>
                <Spin size="large" />
                <div style={{ marginTop: 12, color: 'var(--text-secondary)' }}>AI正在生成变体内容...</div>
              </div>
            )}
            <List
              dataSource={variants}
              renderItem={(variant, idx) => (
                <List.Item key={idx}>
                  <List.Item.Meta
                    title={variant.title}
                    description={
                      <>
                        <Paragraph ellipsis={{ rows: 3, expandable: true, symbol: '展开' }}>
                          {variant.script}
                        </Paragraph>
                        <Space wrap>
                          {(variant.hashtags ?? []).map((tag) => (
                            <Tag key={tag} color="blue">#{tag}</Tag>
                          ))}
                        </Space>
                      </>
                    }
                  />
                </List.Item>
              )}
            />
          </Card>
        </>
      )}
    </div>
  );
};

export default ViralReplicatorPage;
