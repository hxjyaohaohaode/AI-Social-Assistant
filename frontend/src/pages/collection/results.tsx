import React, { useEffect, useState } from 'react';
import { App, Card, Input, Select, Space } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { getCollectionResults } from '@/services/collection';
import type { CollectedContent } from '@/services/collection';
import ContentDataTable from './components/ContentDataTable';
import TypeWriter from '@/components/TypeWriter';

const CollectionResultsPage: React.FC = () => {
  const { message } = App.useApp();

  const [data, setData] = useState<CollectedContent[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [platform, setPlatform] = useState<string | undefined>();

  const fetchData = async () => {
    setLoading(true);
    try {
      const result = await getCollectionResults({
        keyword: keyword || undefined,
        platform,
      });
      setData(result.data?.items ?? []);
    } catch {
      message.error('获取采集结果失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [platform]);

  return (
    <div className="page-container">
      <Card title={<TypeWriter text="采集结果" speed={50} />}>
        <Space style={{ marginBottom: 16 }}>
          <Input
            placeholder="搜索内容..."
            prefix={React.createElement(SearchOutlined)}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onPressEnter={fetchData}
            style={{ width: 250 }}
          />
          <Select
            placeholder="平台筛选"
            allowClear
            value={platform}
            onChange={setPlatform}
            style={{ width: 120 }}
            options={[
              { value: 'douyin', label: '抖音' },
              { value: 'xiaohongshu', label: '小红书' },
              { value: 'wechat_channel', label: '视频号' },
            ]}
          />
        </Space>
        <ContentDataTable data={data} loading={loading} />
      </Card>
    </div>
  );
};

export default CollectionResultsPage;
