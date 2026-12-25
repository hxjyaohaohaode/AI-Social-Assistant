import React, { useEffect, useState, useMemo } from 'react';
import { App, Card, Input, Space, Spin, Empty, Select } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { getAssets, searchAssets } from '@/services/assets';
import type { Asset } from '@/services/assets';
import AssetUploader from './components/AssetUploader';
import AssetDetailDrawer from './components/AssetDetailDrawer';
import TypeWriter from '@/components/TypeWriter';
import MasonryGrid, { type MasonryItem } from '@/components/MasonryGrid';
import ColorReveal from '@/components/ColorReveal';
import Folder3D from '@/components/Folder3D';

/** 素材分类配置 */
const ASSET_CATEGORIES = [
  { key: 'all', label: '全部', color: '#4A6FA5' },
  { key: 'image', label: '图片', color: '#3D7A6E' },
  { key: 'video', label: '视频', color: '#8B6210' },
  { key: 'document', label: '文档', color: '#6B5B95' },
] as const;

const AssetImagesPage: React.FC = () => {
  const { message } = App.useApp();

  const [data, setData] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [filterTags, setFilterTags] = useState<string[]>([]);
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [, setActiveCategory] = useState<string>('all');

  const fetchData = async () => {
    setLoading(true);
    try {
      const result = await getAssets({
        type: 'image',
        keyword: keyword || undefined,
        tags: filterTags.length > 0 ? filterTags : undefined,
      });
      setData(result.data?.items ?? []);
    } catch {
      message.error('获取图片素材失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterTags]);

  const handleSearch = async () => {
    if (!keyword.trim()) {
      fetchData();
      return;
    }
    setLoading(true);
    try {
      const result = await searchAssets({ keyword, type: 'image' });
      setData(result.data?.items ?? []);
    } catch {
      message.error('搜索失败');
    } finally {
      setLoading(false);
    }
  };

  const handleAssetClick = (asset: Asset) => {
    setSelectedAsset(asset);
    setDrawerVisible(true);
  };

  /** 标签或版本更新后刷新列表并同步抽屉中的 asset */
  const handleAssetUpdated = (updated: Asset) => {
    setData((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    setSelectedAsset(updated);
  };

  /** 将 Asset 转换为 MasonryItem */
  const masonryItems: MasonryItem[] = useMemo(() => {
    return data.map((asset) => {
      // 根据宽高比计算瀑布流高度，无尺寸信息时使用默认值
      const aspectHeight = asset.width && asset.height
        ? Math.round((asset.height / asset.width) * 300)
        : 300 + Math.round(Math.random() * 150);
      return {
        id: asset.id,
        img: asset.thumbnailUrl || asset.url,
        height: aspectHeight,
        render: (item) => (
          <ColorReveal
            src={item.img}
            alt={asset.fileName}
            style={{ width: '100%', height: '100%' }}
            onClick={() => handleAssetClick(asset)}
          />
        ),
      };
    });
  }, [data]);

  return (
    <div className="page-container">
      <Card
        title={<TypeWriter text="图片素材" speed={50} />}
        extra={
          <Space wrap>
            <Input
              placeholder="搜索素材..."
              prefix={React.createElement(SearchOutlined)}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onPressEnter={handleSearch}
              style={{ width: 220 }}
            />
            <Select
              mode="tags"
              placeholder="标签筛选"
              value={filterTags}
              onChange={setFilterTags}
              style={{ minWidth: 180 }}
              tokenSeparators={[',']}
              allowClear
            />
            <AssetUploader type="image" onSuccess={fetchData} showCategorySelector />
          </Space>
        }
      >
        {/* 3D 文件夹分类展示 */}
        <div
          style={{
            display: 'flex',
            gap: 32,
            justifyContent: 'center',
            padding: '24px 0 32px',
            flexWrap: 'wrap',
          }}
        >
          {ASSET_CATEGORIES.map((cat) => (
            <Folder3D
              key={cat.key}
              color={cat.color}
              size={1.1}
              label={cat.label}
              onClick={() => setActiveCategory(cat.key)}
            />
          ))}
        </div>

        {/* 瀑布流展示 */}
        {loading ? (
          <div style={{ textAlign: 'center', padding: 60 }}><Spin size="large" /></div>
        ) : masonryItems.length === 0 ? (
          <Empty description="暂无素材" />
        ) : (
          <MasonryGrid
            items={masonryItems}
            animateFrom="bottom"
            scaleOnHover
            hoverScale={0.97}
            blurToFocus
            stagger={0.04}
          />
        )}
      </Card>
      <AssetDetailDrawer
        visible={drawerVisible}
        asset={selectedAsset}
        onClose={() => { setDrawerVisible(false); setSelectedAsset(null); }}
        onDeleted={fetchData}
        onAssetUpdated={handleAssetUpdated}
      />
    </div>
  );
};

export default AssetImagesPage;
