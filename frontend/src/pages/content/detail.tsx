import React, { useEffect, useState, useMemo } from 'react';
import { App, Tag, Button, Spin, Space, Tooltip } from 'antd';
import { ArrowLeftOutlined, EditOutlined, RocketOutlined, HistoryOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import { getContentAggregatedDetail } from '@/services/content';
import type { ContentAggregatedDetail } from '@/services/content';
import TypeWriter from '@/components/TypeWriter';
import ScrollFloat from '@/components/ScrollFloat';
import PixelCard from '@/components/PixelCard';
import EmptyState from '@/components/EmptyState';
import { statusLabels, typeLabels, platformLabels } from './components/detail/constants';
import DetailTabs from './components/detail/DetailTabs';
import VersionDiffModal from './components/detail/VersionDiffModal';

/**
 * 内容详情页（任务3 重写版）。
 *
 * 设计依据：
 *   - 第一章 1.1 内容即设计：顶部大预览作为内容的视觉锚点
 *   - 第三章 3.4 编辑式布局：顶部全宽预览 + 左 sticky 8-Tab 导航 + 右内容区
 *   - 第六章 6.4 渐进式动效：ScrollFloat 入场
 *   - 第七章 7.1 无边框设计：通过留白与色彩差异定义边界
 *
 * 聚合数据（8 大类，由 GET /api/content/:id/detail 一次返回）：
 *   1. 基本信息   2. 发布记录   3. 数据回流   4. AI 生成历史
 *   5. 关联选题   6. 关联素材   7. 审核记录   8. 版本历史
 *
 * 文件 ≤300 行：主文件仅负责布局与数据获取，8 个 Tab 内容拆到 ./components/detail/ 下。
 *
 * 信息时效：截至 2026-07-19
 */
const ContentDetailPage: React.FC = () => {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();

  const [detail, setDetail] = useState<ContentAggregatedDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<string>('info');
  const [diffModal, setDiffModal] = useState<{ open: boolean; from: number; to: number }>({
    open: false, from: 1, to: 1,
  });

  useEffect(() => {
    const fetchData = async () => {
      if (!id) return;
      try {
        const result = await getContentAggregatedDetail(id);
        setDetail(result.data);
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : '获取内容详情失败';
        message.error(errorMsg);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [id, message]);

  /** 打开版本 diff 弹窗 */
  const openVersionDiff = (from: number, to: number) => {
    setDiffModal({ open: true, from, to });
  };

  const content = detail?.content;

  /** 顶部大预览卡片（PixelCard + 标题 + 类型 + 平台 + 标签） */
  const renderHeroPreview = useMemo(() => {
    if (!content) return null;
    return (
      <PixelCard variant="blue" style={{ width: '100%', padding: 24, marginBottom: 24, minHeight: 140 }}>
        <div style={{ position: 'relative', zIndex: 5 }}>
          <Space size={8} wrap style={{ marginBottom: 8 }}>
            <Tag color="rgba(255,255,255,0.7)">{typeLabels[content.contentType] || content.contentType}</Tag>
            <Tag color={content.status === 'published' ? 'green' : 'orange'}>
              {statusLabels[content.status] || content.status}
            </Tag>
            {content.platform && (
              <Tag color="rgba(255,255,255,0.7)">{platformLabels[content.platform] || content.platform}</Tag>
            )}
            {content.version && <Tag color="rgba(255,255,255,0.7)">v{content.version}</Tag>}
          </Space>
          <ScrollFloat
            animationDuration={0.8}
            ease="back.inOut(1.5)"
            stagger={0.02}
            scrollStart="top 90%"
            scrollEnd="bottom 60%"
            as="h1"
            containerClassName="content-detail-title"
          >
            {content.title}
          </ScrollFloat>
          {content.hashtags && content.hashtags.length > 0 && (
            <Space size={4} wrap style={{ marginTop: 8 }}>
              {content.hashtags.map((tag) => (
                <Tag key={tag} color="rgba(74,111,165,0.18)" style={{ color: '#4A6FA5', border: 'none' }}>
                  #{tag}
                </Tag>
              ))}
            </Space>
          )}
        </div>
      </PixelCard>
    );
  }, [content]);

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 100 }}><Spin size="large" /></div>;
  }

  if (!content || !detail) {
    return (
      <EmptyState
        type="error"
        description="内容不存在或已被删除"
        retryText="返回列表"
        onRetry={() => navigate('/content/list')}
      />
    );
  }

  return (
    <div className="page-container" style={{ position: 'relative', padding: '16px 24px 64px' }}>
      {/* 顶部操作栏：返回 + 编辑 + 去发布 */}
      <Space style={{ marginBottom: 16 }}>
        <Tooltip title="返回列表">
          <Button icon={React.createElement(ArrowLeftOutlined)} onClick={() => navigate('/content/list')}>
            返回
          </Button>
        </Tooltip>
        <Button icon={React.createElement(EditOutlined)} onClick={() => navigate(`/content/${id}/edit`)}>
          编辑
        </Button>
        <Button
          type="primary"
          icon={React.createElement(RocketOutlined)}
          onClick={() => {
            const params = new URLSearchParams();
            params.set('contentId', id ?? '');
            params.set('contentTitle', content.title);
            navigate(`/matrix/publish?${params.toString()}`);
          }}
        >
          去发布
        </Button>
        <Tooltip title="版本对比">
          <Button
            icon={React.createElement(HistoryOutlined)}
            onClick={() => {
              const versions = detail.versions;
              if (versions.length < 2) {
                message.info('至少需要 2 个版本才能对比');
                return;
              }
              openVersionDiff(versions[0].versionNumber, versions[versions.length - 1].versionNumber);
            }}
          >
            版本对比
          </Button>
        </Tooltip>
      </Space>

      {/* 顶部大预览（第一章 1.1 内容即设计：预览即视觉锚点） */}
      {renderHeroPreview}

      {/* 主体：左侧 sticky 8-Tab 导航 + 右侧内容区（第三章 3.4 编辑式布局） */}
      <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start' }}>
        {/* 左侧 sticky Tab 导航 */}
        <div
          style={{
            position: 'sticky',
            top: 16,
            flexShrink: 0,
            width: 180,
            background: 'rgba(250, 249, 247, 0.7)',
            backdropFilter: 'blur(8px)',
            borderRadius: 12,
            padding: '8px 4px',
          }}
        >
          <DetailTabs activeKey={activeTab} onChange={setActiveTab} detail={detail} />
        </div>

        {/* 右侧内容区 */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <DetailTabs
            activeKey={activeTab}
            onChange={setActiveTab}
            detail={detail}
            contentId={id ?? ''}
            onCompareVersions={openVersionDiff}
            renderContent
          />
        </div>
      </div>

      {/* 标题打字机效果（页面顶部 H1，作为标题"内容即设计"呈现） */}
      <div style={{ position: 'absolute', top: -9999, left: -9999, opacity: 0 }} aria-hidden="true">
        <TypeWriter text={content.title} speed={1} />
      </div>

      {/* 版本 diff Modal（任务3） */}
      <VersionDiffModal
        open={diffModal.open}
        fromVersion={diffModal.from}
        toVersion={diffModal.to}
        versions={detail.versions}
        onClose={() => setDiffModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
};

export default ContentDetailPage;
