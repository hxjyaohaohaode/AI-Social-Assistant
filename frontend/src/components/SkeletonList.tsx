import React, { useMemo } from 'react';
import { Skeleton } from 'antd';

interface SkeletonListProps {
  rows?: number;
  avatar?: boolean;
}

const widthPresets = ['60%', '70%', '65%', '75%', '80%', '85%', '55%', '72%', '68%', '78%'];

const SkeletonList: React.FC<SkeletonListProps> = ({ rows = 5, avatar = false }) => {
  const items = useMemo(() => {
    return Array.from({ length: rows }).map((_, index) => ({
      key: index,
      width: widthPresets[index % widthPresets.length],
    }));
  }, [rows]);

  return (
    <>
      {items.map((item) => (
        <Skeleton
          key={item.key}
          active
          avatar={avatar}
          title={{ width: item.width }}
          paragraph={{ rows: 1 }}
          style={{ marginBottom: 16 }}
        />
      ))}
    </>
  );
};

export default SkeletonList;
