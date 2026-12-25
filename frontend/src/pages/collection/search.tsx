import React, { useState, useCallback, useMemo } from 'react';
import {
  App,
  Card,
  Input,
  Button,
  Checkbox,
  Tabs,
  List,
  Tag,
  Space,
  Empty,
  Alert,
  Skeleton,
} from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import TypeWriter from '@/components/TypeWriter';
import {
  multiPlatformSearch,
  getCozeConfig,
} from '@/services/sprite-assistant';
import type {
  CozePlatform,
  MultiPlatformSearchResult,
} from '@/services/sprite-assistant';
import { PLATFORM_OPTIONS, PLATFORM_LABEL_MAP } from './constants';
import SearchResultItem from './components/SearchResultItem';

/**
 * 多平台信息搜集页（Coze 工作流驱动）
 *
 * 设计意图：
 *   1. 通过 Coze 工作流实时搜索小红书 / 抖音 / 网络热点内容
 *   2. 多平台并行搜索，单平台失败不阻塞其他平台
 *   3. 结果按平台分组展示（Tabs），便于横向对比
 *
 * 信息来源：任务规格书 SubTask 10.5
 *
 * 与 results.tsx 的区别：
 *   - results.tsx 查询数据库中已采集的历史内容
 *   - search.tsx 实时调用 Coze 工作流进行多平台搜索
 *
 * 架构说明：
 *   - 常量（PLATFORM_OPTIONS/PLATFORM_LABEL_MAP）抽离到 constants.ts
 *   - 单条结果卡片抽离到 components/SearchResultItem.tsx
 *   - 主文件聚焦：搜索表单 + 平台多选 + 结果 Tabs 编排
 */

const CollectionSearchPage: React.FC = () => {
  const { message } = App.useApp();

  const [query, setQuery] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<CozePlatform[]>([
    'xiaohongshu',
    'douyin',
    'web',
  ]);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<MultiPlatformSearchResult | null>(null);
  const [errors, setErrors] = useState<Partial<Record<CozePlatform, string>>>({});
  const [cozeEnabled, setCozeEnabled] = useState<boolean | null>(null);

  // 初次加载：检查 Coze 配置是否就绪
  React.useEffect(() => {
    getCozeConfig()
      .then((res) => {
        setCozeEnabled(res.data?.enabled ?? true);
        if (!res.data?.hasToken) {
          message.warning('未配置 Coze API Token，请在设置页配置后再使用搜索');
        }
      })
      .catch(() => {
        setCozeEnabled(false);
      });
  }, [message]);

  const handleSearch = useCallback(async () => {
    if (!query.trim()) {
      message.warning('请输入搜索关键词');
      return;
    }
    if (selectedPlatforms.length === 0) {
      message.warning('请至少选择一个搜索平台');
      return;
    }

    setLoading(true);
    setResults(null);
    setErrors({});

    try {
      const res = await multiPlatformSearch({
        query: query.trim(),
        platforms: selectedPlatforms,
        limit: 20,
      });
      setResults(res.data?.results ?? ({} as MultiPlatformSearchResult));
      setErrors(res.data?.errors ?? {});

      const platformCount = selectedPlatforms.length;
      const failedCount = Object.keys(res.data?.errors ?? {}).length;
      if (failedCount > 0) {
        message.warning(
          `搜索完成：${platformCount - failedCount}/${platformCount} 个平台成功`,
        );
      } else {
        message.success(`搜索完成：${platformCount} 个平台全部成功`);
      }
    } catch {
      message.error('搜索失败，请检查 Coze 配置后重试');
    } finally {
      setLoading(false);
    }
  }, [query, selectedPlatforms, message]);

  const handlePlatformChange = useCallback(
    (checkedValues: CozePlatform[]) => {
      setSelectedPlatforms(checkedValues);
    },
    [],
  );

  // 当前 Tabs：仅展示已搜索的平台
  const tabItems = useMemo(() => {
    if (!results) return [];
    return selectedPlatforms
      .filter((p) => results[p] !== undefined)
      .map((platform) => {
        const items = results[platform] ?? [];
        const errorMsg = errors[platform];
        return {
          key: platform,
          label: (
            <span>
              {PLATFORM_LABEL_MAP[platform]}
              <Tag
                color={errorMsg ? 'error' : items.length > 0 ? 'success' : 'default'}
                style={{ marginLeft: 8 }}
              >
                {errorMsg ? '失败' : items.length}
              </Tag>
            </span>
          ),
          children: errorMsg ? (
            <Alert
              type="error"
              message={`${PLATFORM_LABEL_MAP[platform]} 搜索失败`}
              description={errorMsg}
              showIcon
            />
          ) : items.length === 0 ? (
            <Empty description="暂无搜索结果" />
          ) : (
            <List
              dataSource={items}
              renderItem={(item) => <SearchResultItem item={item} />}
              pagination={{ pageSize: 10, size: 'small' }}
            />
          ),
        };
      });
  }, [results, selectedPlatforms, errors]);

  return (
    <div className="page-container">
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        {cozeEnabled === false && (
          <Alert
            type="warning"
            message="Coze 服务未启用"
            description="请前往「系统设置 → Coze 配置」启用服务并配置 API Token 与工作流 ID"
            showIcon
          />
        )}

        <Card title={<TypeWriter text="多平台信息搜集" speed={50} />}>
          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            {/* 搜索输入区 */}
            <Input
              placeholder="输入关键词，多平台并行搜索（小红书 / 抖音 / 网络热点）..."
              prefix={React.createElement(SearchOutlined)}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onPressEnter={handleSearch}
              size="large"
              allowClear
              disabled={cozeEnabled === false}
              aria-label="搜索关键词输入框"
            />

            {/* 平台多选 + 搜索按钮 */}
            <Space
              style={{
                width: '100%',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
              }}
            >
              <Checkbox.Group
                value={selectedPlatforms}
                onChange={handlePlatformChange}
                options={PLATFORM_OPTIONS.map((opt) => ({
                  label: (
                    <span>
                      <span
                        style={{
                          display: 'inline-block',
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: opt.color,
                          marginRight: 6,
                          verticalAlign: 'middle',
                        }}
                        aria-hidden="true"
                      />
                      {opt.label}
                    </span>
                  ),
                  value: opt.value,
                }))}
              />
              <Button
                type="primary"
                size="large"
                icon={React.createElement(SearchOutlined)}
                onClick={handleSearch}
                loading={loading}
                disabled={cozeEnabled === false}
              >
                并行搜索
              </Button>
            </Space>
          </Space>
        </Card>

        {/* 搜索结果区 */}
        <Card>
          {loading ? (
            <Skeleton active paragraph={{ rows: 6 }} />
          ) : results ? (
            <Tabs items={tabItems} destroyInactiveTabPane={false} />
          ) : (
            <Empty description="输入关键词并选择平台后点击「并行搜索」" />
          )}
        </Card>
      </Space>
    </div>
  );
};

export default CollectionSearchPage;
