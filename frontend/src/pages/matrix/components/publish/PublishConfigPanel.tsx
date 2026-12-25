import React, { useMemo, useState } from 'react';
import { Card, Button, Select, Space, Tooltip, Tag, Empty, Typography, App } from 'antd';
import {
  SendOutlined, PlusOutlined, LinkOutlined, CheckCircleOutlined, AppstoreOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import TypeWriter from '@/components/TypeWriter';
import { platformLabels, platformColors, getContentTypeIcon } from './constants';
import AssetPickerModal from './AssetPickerModal';
import ScheduledTimeStep from './ScheduledTimeStep';
import { recommendAccounts } from '@/services/matrix';
import type { Asset } from '@/services/assets';
import type { PlatformAccount, ContentProfile } from '@/types/account';
import type { Content } from '@/types/content';

const { Text } = Typography;

interface PublishConfigPanelProps {
  contents: Content[];
  selectedContentId: string | null;
  onSelectContent: (id: string) => void;
  accounts: PlatformAccount[];
  selectedAccountIds: string[];
  onChangeAccountIds: (ids: string[]) => void;
  scheduledTime: dayjs.Dayjs | null;
  onChangeScheduledTime: (time: dayjs.Dayjs | null) => void;
  loading: boolean;
  onPublish: () => void;
  /** 从素材库选中素材后回调（由父组件创建 content 草稿） */
  onPickAssets: (assets: Asset[]) => void;
  /**
   * 是否隐藏内置时间选择器（默认 false）。
   * 当父组件使用外部排期方式（如三模式 Tab）时设为 true，
   * 此处仅以只读方式展示已选时段。
   */
  hideTimePicker?: boolean;
}

/**
 * 发布配置面板（从 publish.tsx 提取的左栏子组件）。
 *
 * 职责：三步引导式发布配置（选内容 → 选账号 → 选时间）+ 操作按钮 + 影响范围提示。
 * coveredPlatforms、isPublishDisabled 等派生数据在组件内部计算，减少 props 传递。
 *
 * 设计规范合规：渐进式浏览（步骤 1→2→3），主文件 ≤300 行。
 */
const PublishConfigPanel: React.FC<PublishConfigPanelProps> = ({
  contents, selectedContentId, onSelectContent,
  accounts, selectedAccountIds, onChangeAccountIds,
  scheduledTime, onChangeScheduledTime,
  loading, onPublish, onPickAssets,
  hideTimePicker = false,
}) => {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [assetPickerVisible, setAssetPickerVisible] = useState(false);
  const [recommendLoading, setRecommendLoading] = useState(false);

  const coveredPlatforms = useMemo(() => {
    const set = new Set(
      accounts.filter((a) => selectedAccountIds.includes(a.id)).map((a) => a.platform),
    );
    return Array.from(set);
  }, [accounts, selectedAccountIds]);

  const isPublishDisabled = !selectedContentId || selectedAccountIds.length === 0;
  const getDisabledReason = () => {
    if (!selectedContentId) return '请先选择要发布的内容';
    if (selectedAccountIds.length === 0) return '请先选择发布账号';
    return '';
  };

  /** Task 18.3：AI 智能账号推荐，自动勾选推荐账号 */
  const handleRecommendAccounts = async () => {
    if (!selectedContentId) {
      message.warning('请先选择要发布的内容');
      return;
    }
    const selectedContent = contents.find((c) => c.id === selectedContentId);
    if (!selectedContent) {
      message.warning('未找到选中内容');
      return;
    }
    setRecommendLoading(true);
    try {
      const contentProfile: ContentProfile = {
        contentType: (selectedContent.contentType as ContentProfile['contentType']) || 'article',
        title: selectedContent.title,
        summary: selectedContent.body?.slice(0, 200),
        tags: Array.isArray(selectedContent.metadata?.tags) ? (selectedContent.metadata!.tags as string[]) : undefined,
        platform: selectedContent.metadata?.platform as ContentProfile['platform'] | undefined,
      };
      const result = await recommendAccounts(contentProfile);
      const recs = result.data?.recommendations ?? [];
      if (recs.length === 0) {
        message.info('暂无推荐账号，请手动选择');
      } else {
        const recommendedIds = recs.map((r) => r.accountId);
        const merged = Array.from(new Set([...selectedAccountIds, ...recommendedIds]));
        onChangeAccountIds(merged);
        message.success(`AI 推荐了 ${recs.length} 个账号，已自动勾选`);
      }
    } catch {
      message.error('AI 推荐账号失败，请稍后重试');
    } finally {
      setRecommendLoading(false);
    }
  };

  return (
    <>
      <Card title={<TypeWriter text="发布配置" speed={50} />} style={{ marginBottom: 16 }}>
        <Space direction="vertical" style={{ width: '100%' }} size="large">

          {/* 步骤 1：选择内容 */}
          <div>
            <div style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Tag color="blue" style={{ marginRight: 0 }}>1</Tag>
              <Text strong>选择内容</Text>
              <Button
                type="link"
                size="small"
                icon={<AppstoreOutlined />}
                onClick={() => setAssetPickerVisible(true)}
              >
                从素材库选择
              </Button>
              {contents.length === 0 && (
                <Button type="link" size="small" icon={<PlusOutlined />} onClick={() => navigate('/content/create')}>
                  去创建
                </Button>
              )}
            </div>
            {contents.length === 0 ? (
              <Empty description="暂无可发布内容" image={Empty.PRESENTED_IMAGE_SIMPLE} style={{ margin: '8px 0' }} />
            ) : (
              <Select
                placeholder="选择已审核通过的内容"
                value={selectedContentId}
                onChange={onSelectContent}
                style={{ width: '100%' }}
                allowClear
                showSearch
                optionFilterProp="label"
                options={contents.map((c) => ({
                  value: c.id,
                  label: (
                    <Space size={4}>
                      {getContentTypeIcon(c.contentType)}
                      <span>{c.title}</span>
                    </Space>
                  ),
                }))}
              />
            )}
          </div>

          {/* 步骤 2：选择账号 */}
          <div>
            <div style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Tag color="blue" style={{ marginRight: 0 }}>2</Tag>
              <Text strong>选择账号</Text>
              {accounts.length === 0 && (
                <Button type="link" size="small" icon={<LinkOutlined />} onClick={() => navigate('/matrix/accounts')}>
                  去绑定
                </Button>
              )}
              {accounts.length > 0 && (
                <>
                  <Button type="link" size="small" onClick={() => onChangeAccountIds(accounts.map((a) => a.id))}>
                    全选
                  </Button>
                  {/* Task 18.3：AI 智能账号推荐 */}
                  <Button
                    type="link"
                    size="small"
                    icon={<ThunderboltOutlined />}
                    loading={recommendLoading}
                    onClick={handleRecommendAccounts}
                    disabled={!selectedContentId}
                  >
                    AI 推荐账号
                  </Button>
                </>
              )}
            </div>
            {accounts.length === 0 ? (
              <Empty description="暂无绑定账号" image={Empty.PRESENTED_IMAGE_SIMPLE} style={{ margin: '8px 0' }} />
            ) : (
              <Select
                mode="multiple"
                placeholder="选择要发布的账号（可多选）"
                value={selectedAccountIds}
                onChange={onChangeAccountIds}
                style={{ width: '100%' }}
                allowClear
                showSearch
                optionFilterProp="label"
                options={accounts.map((a) => ({
                  value: a.id,
                  label: (
                    <Space size={4}>
                      <Tag color={platformColors[a.platform] || '#4A6FA5'} style={{ marginRight: 0, fontSize: 10, lineHeight: '16px', padding: '0 4px' }}>
                        {platformLabels[a.platform] || a.platform}
                      </Tag>
                      <span>{a.displayName || a.platformUsername || a.id}</span>
                    </Space>
                  ),
                }))}
              />
            )}
          </div>

          {/* 步骤 3：定时发布（抽离到 ScheduledTimeStep 子组件） */}
          <ScheduledTimeStep
            scheduledTime={scheduledTime}
            onChangeScheduledTime={onChangeScheduledTime}
            hideTimePicker={hideTimePicker}
          />

          {/* 操作按钮 + 影响范围 */}
          <div style={{ borderTop: '1px solid var(--border-color, #f0f0f0)', paddingTop: 16 }}>
            <Space direction="vertical" style={{ width: '100%' }}>
              <Space>
                <Tooltip title={getDisabledReason()}>
                  <span>
                    <Button
                      type="primary"
                      icon={<SendOutlined />}
                      loading={loading}
                      onClick={onPublish}
                      disabled={isPublishDisabled}
                    >
                      {scheduledTime && scheduledTime.isAfter(dayjs()) ? '定时发布' : '一键发布'}
                    </Button>
                  </span>
                </Tooltip>
              </Space>
              {selectedAccountIds.length > 0 && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  <CheckCircleOutlined style={{ color: '#3D7A6E' }} />
                  {' '}将发布到 {selectedAccountIds.length} 个账号，覆盖 {coveredPlatforms.length} 个平台
                  {' '}（{coveredPlatforms.map((p) => platformLabels[p] || p).join('、')}）
                </Text>
              )}
            </Space>
          </div>
        </Space>
      </Card>

      {/* 素材选择器：从素材库选择素材后回调父组件创建 content 草稿 */}
      <AssetPickerModal
        visible={assetPickerVisible}
        onCancel={() => setAssetPickerVisible(false)}
        onOk={(assets) => {
          setAssetPickerVisible(false);
          onPickAssets(assets);
        }}
      />
    </>
  );
};

export default PublishConfigPanel;
