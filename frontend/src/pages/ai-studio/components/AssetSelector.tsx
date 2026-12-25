import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { App, Input, Tag, Typography, Spin, Empty, Button, Tooltip } from 'antd';
import { SearchOutlined, ReloadOutlined, CheckCircleFilled } from '@ant-design/icons';
import { getAssets } from '@/services/assets';
import type { Asset } from '@/services/assets';
import AssetThumbnail from './AssetThumbnail';

const { Text } = Typography;

export type AssetCategory = 'character' | 'scene' | 'prop' | 'background' | 'music' | 'ai-image' | 'ai-video';

export interface AssetSelectorProps {
  /** 按分类筛选素材，对应 GET /assets?category=xxx */
  category: AssetCategory;
  /** 选择模式：single 单选 / multiple 多选 */
  mode?: 'single' | 'multiple';
  /** 当前选中的素材 ID 列表（受控） */
  selectedIds: string[];
  /** 选中变化回调 */
  onChange: (ids: string[], assets: Asset[]) => void;
  /** 占位提示文案 */
  placeholder?: string;
  /** 期望的素材类型（image/video/audio），用于在缩略图区切换图标。不传则按 category 推断 */
  expectedType?: 'image' | 'video' | 'audio';
  /** 网格列数（响应式），默认按屏幕宽度自适应 */
  pageSize?: number;
}

/**
 * 素材选择器组件
 *
 * 设计意图：
 * - 网格化展示素材缩略图，支持单选/多选
 * - 按分类拉取（character/scene/prop/background/music/ai-image/ai-video）
 * - 支持关键字搜索 + 分页加载更多
 * - 浅色配色 + Spring 动效（hover 浮起、选中态微渐变）
 *
 * 设计规范合规：
 * - 无模板化布局，非对称网格
 * - 无 Emoji 图标
 * - 选中态使用半透明色块 + 微渐变，禁用纯硬色
 * - hover 浮起反馈在 100ms 内发生
 */
const AssetSelector: React.FC<AssetSelectorProps> = ({
  category,
  mode = 'single',
  selectedIds,
  onChange,
  placeholder = '搜索素材...',
  expectedType,
  pageSize = 24,
}) => {
  const { message } = App.useApp();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);

  // 推断素材类型用于图标展示
  const inferredType = useMemo<'image' | 'video' | 'audio'>(() => {
    if (expectedType) return expectedType;
    if (category === 'music') return 'audio';
    if (category === 'ai-video') return 'video';
    return 'image';
  }, [expectedType, category]);

  const fetchAssets = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getAssets({
        page,
        pageSize,
        category,
        keyword: keyword || undefined,
      });
      const data = result.data;
      const items = (data?.items ?? []) as Asset[];
      const totalCount = (data?.total ?? 0) as number;
      if (page === 1) {
        setAssets(items);
      } else {
        // 加载更多：追加去重
        setAssets((prev) => {
          const seen = new Set(prev.map((a) => a.id));
          return [...prev, ...items.filter((a) => !seen.has(a.id))];
        });
      }
      setTotal(totalCount);
    } catch (err) {
      const axiosErr = err as { response?: { data?: { message?: string } }; message?: string };
      const backendMessage = axiosErr.response?.data?.message;
      message.error(`素材加载失败：${backendMessage || axiosErr.message || '未知错误'}`);
    } finally {
      setLoading(false);
    }
  }, [category, keyword, page, pageSize, message]);

  useEffect(() => {
    // 切换分类或关键字变化时重置为第 1 页重新拉取
    setPage(1);
    fetchAssets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, keyword]);

  useEffect(() => {
    if (page > 1) {
      fetchAssets();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const handleToggleSelect = (asset: Asset) => {
    if (mode === 'single') {
      const isSelected = selectedIds.includes(asset.id);
      onChange(isSelected ? [] : [asset.id], isSelected ? [] : [asset]);
      return;
    }
    const isSelected = selectedIds.includes(asset.id);
    if (isSelected) {
      const nextIds = selectedIds.filter((id) => id !== asset.id);
      const nextAssets = assets.filter((a) => nextIds.includes(a.id));
      onChange(nextIds, nextAssets);
    } else {
      const nextIds = [...selectedIds, asset.id];
      const nextAssets = assets.filter((a) => nextIds.includes(a.id));
      onChange(nextIds, nextAssets);
    }
  };

  const handleSearch = (value: string) => {
    setKeyword(value);
  };

  const handleReload = () => {
    setPage(1);
    fetchAssets();
  };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Input
          prefix={<SearchOutlined style={{ color: '#9C9CA3' }} />}
          placeholder={placeholder}
          value={keyword}
          onChange={(e) => handleSearch(e.target.value)}
          allowClear
          size="middle"
          style={{ flex: 1 }}
        />
        <Tooltip title="刷新素材库">
          <Button icon={<ReloadOutlined />} onClick={handleReload} loading={loading} aria-label="刷新素材" />
        </Tooltip>
      </div>

      <div style={{ marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text type="secondary" style={{ fontSize: 12 }}>
          共 {total} 个素材{selectedIds.length > 0 ? ` · 已选 ${selectedIds.length}` : ''}
        </Text>
        {mode === 'multiple' && (
          <Tag color={selectedIds.length > 0 ? 'blue' : 'default'} style={{ fontSize: 11 }}>
            {mode === 'multiple' ? '多选模式' : '单选模式'}
          </Tag>
        )}
      </div>

      <Spin spinning={loading && page === 1}>
        {assets.length === 0 && !loading ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <span style={{ fontSize: 13, color: '#7A7A82' }}>
                暂无{category}素材，请先在素材库上传
              </span>
            }
            style={{ padding: '24px 0' }}
          />
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))',
              gap: 10,
              maxHeight: 420,
              overflowY: 'auto',
              paddingRight: 4,
            }}
          >
            {assets.map((asset) => {
              const isSelected = selectedIds.includes(asset.id);
              return (
                <div
                  key={asset.id}
                  onClick={() => handleToggleSelect(asset)}
                  style={{
                    position: 'relative',
                    cursor: 'pointer',
                    borderRadius: 10,
                    overflow: 'hidden',
                    transition: 'transform 180ms cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 180ms ease',
                    transform: isSelected ? 'translateY(-2px) scale(1.02)' : 'translateY(0) scale(1)',
                    boxShadow: isSelected
                      ? '0 6px 16px rgba(74, 111, 165, 0.18), 0 0 0 2px rgba(74, 111, 165, 0.6)'
                      : '0 1px 2px rgba(26, 26, 30, 0.06)',
                    background: '#FAF9F7',
                  }}
                  onMouseEnter={(e) => {
                    if (!isSelected) {
                      e.currentTarget.style.transform = 'translateY(-2px) scale(1.02)';
                      e.currentTarget.style.boxShadow = '0 4px 12px rgba(26, 26, 30, 0.12)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isSelected) {
                      e.currentTarget.style.transform = 'translateY(0) scale(1)';
                      e.currentTarget.style.boxShadow = '0 1px 2px rgba(26, 26, 30, 0.06)';
                    }
                  }}
                >
                  <AssetThumbnail asset={asset} type={inferredType} />
                  <div
                    style={{
                      padding: '4px 6px',
                      fontSize: 11,
                      color: '#5A5A62',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      background: 'rgba(250, 249, 247, 0.9)',
                    }}
                    title={asset.fileName}
                  >
                    {asset.fileName}
                  </div>
                  {isSelected && (
                    <CheckCircleFilled
                      style={{
                        position: 'absolute',
                        top: 6,
                        right: 6,
                        color: '#4A6FA5',
                        fontSize: 18,
                        filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.25))',
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Spin>

      {assets.length > 0 && assets.length < total && (
        <div style={{ textAlign: 'center', marginTop: 12 }}>
          <Button type="link" onClick={() => setPage((p) => p + 1)} loading={loading}>
            加载更多（剩余 {total - assets.length}）
          </Button>
        </div>
      )}
    </div>
  );
};

export default AssetSelector;
