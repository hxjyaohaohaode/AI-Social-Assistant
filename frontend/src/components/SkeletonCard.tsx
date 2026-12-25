/**
 * 增强骨架屏组件（UX 优化任务 1.1）
 *
 * 在原 SkeletonList 基础上扩展为多形态骨架屏，统一入口：
 *   - type="list"    多行卡片占位（默认，向后兼容 SkeletonList）
 *   - type="card"    网格卡片占位（用于 Bento Grid / 素材网格）
 *   - type="detail"  左图右文详情占位
 *   - type="table"   行列表格占位
 *
 * 使用示例：
 *   <SkeletonCard type="list" count={5} />
 *   <SkeletonCard type="card" count={8} />
 *   <SkeletonCard type="detail" />
 *   <SkeletonCard type="table" count={6} />
 *
 * 设计依据：《界面设计规范.md》第六章 6.1 极致丝滑——active 动画由 antd 提供，
 * 自身仅操作 opacity/transform，保证 60fps。浅色基底（规范 2.1）+ 无硬色（规范 2.2）。
 *
 * 信息时效：截至 2026-07-19
 */
import React, { useMemo } from 'react';
import { Skeleton, Row, Col } from 'antd';

export type SkeletonType = 'list' | 'card' | 'detail' | 'table';

export interface SkeletonCardProps {
  /** 骨架屏形态，默认 list */
  type?: SkeletonType;
  /** 渲染数量（list/card/table 生效），默认 5 / 8 / 6
   *  - list:   默认 5 行
   *  - card:   默认 8 张（按 4 列响应式排布）
   *  - table:  默认 6 行
   *  - detail: 忽略 count，固定渲染 1 组
   */
  count?: number;
  /** list 类型是否显示头像（向后兼容 SkeletonList 的 avatar 参数） */
  avatar?: boolean;
  /** 额外类名 */
  className?: string;
  /** 额外样式 */
  style?: React.CSSProperties;
}

const LIST_WIDTHS = ['60%', '70%', '65%', '75%', '80%', '85%', '55%', '72%', '68%', '78%'];

/** 列表骨架屏：多行卡片占位 */
const ListSkeleton: React.FC<{ count: number; avatar: boolean }> = ({ count, avatar }) => {
  const items = useMemo(
    () =>
      Array.from({ length: count }).map((_, index) => ({
        key: index,
        width: LIST_WIDTHS[index % LIST_WIDTHS.length],
      })),
    [count],
  );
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

/** 网格卡片骨架屏：用于 Bento Grid / 素材网格 */
const CardSkeleton: React.FC<{ count: number }> = ({ count }) => {
  const items = useMemo(
    () => Array.from({ length: count }).map((_, index) => ({ key: index, height: 180 + (index % 3) * 24 })),
    [count],
  );
  return (
    <Row gutter={[16, 24]}>
      {items.map((item) => (
        <Col xs={24} sm={12} md={8} lg={6} key={item.key}>
          <div
            style={{
              background: 'rgba(245, 243, 239, 0.6)',
              borderRadius: 12,
              padding: 16,
              border: '1px solid rgba(232, 231, 227, 0.5)',
            }}
          >
            <Skeleton.Image active style={{ width: '100%', height: item.height, borderRadius: 8 }} />
            <Skeleton
              active
              title={{ width: '70%' }}
              paragraph={{ rows: 1, width: '40%' }}
              style={{ marginTop: 12 }}
            />
          </div>
        </Col>
      ))}
    </Row>
  );
};

/** 详情骨架屏：左图右文布局 */
const DetailSkeleton: React.FC = () => (
  <Row gutter={24}>
    <Col xs={24} md={10}>
      <div
        style={{
          background: 'rgba(245, 243, 239, 0.6)',
          borderRadius: 12,
          padding: 16,
          border: '1px solid rgba(232, 231, 227, 0.5)',
        }}
      >
        <Skeleton.Image active style={{ width: '100%', height: 280, borderRadius: 8 }} />
      </div>
    </Col>
    <Col xs={24} md={14}>
      <Skeleton active title={{ width: '50%' }} paragraph={{ rows: 1, width: '30%' }} />
      <Skeleton active title={{ width: '80%' }} paragraph={{ rows: 4 }} style={{ marginTop: 16 }} />
      <Skeleton active title={{ width: '40%' }} paragraph={{ rows: 2, width: '60%' }} style={{ marginTop: 16 }} />
    </Col>
  </Row>
);

/** 表格骨架屏：行列占位 */
const TableSkeleton: React.FC<{ count: number }> = ({ count }) => {
  const rows = useMemo(
    () => Array.from({ length: count }).map((_, index) => ({ key: index, widths: ['25%', '40%', '20%', '15%'] })),
    [count],
  );
  return (
    <div
      style={{
        background: 'rgba(250, 249, 247, 0.6)',
        borderRadius: 8,
        padding: '12px 16px',
        border: '1px solid rgba(232, 231, 227, 0.4)',
      }}
    >
      {/* 表头 */}
      <div style={{ display: 'flex', gap: 16, marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid rgba(232, 231, 227, 0.5)' }}>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton.Input key={i} active size="small" style={{ width: ['25%', '40%', '20%', '15%'][i], border: 'none' }} />
        ))}
      </div>
      {/* 数据行 */}
      {rows.map((row) => (
        <div
          key={row.key}
          style={{ display: 'flex', gap: 16, marginBottom: 12, alignItems: 'center' }}
        >
          {row.widths.map((w, i) => (
            <Skeleton
              key={i}
              active
              title={{ width: w }}
              paragraph={false}
              style={{ flex: 1, margin: 0 }}
            />
          ))}
        </div>
      ))}
    </div>
  );
};

const SkeletonCard: React.FC<SkeletonCardProps> = ({
  type = 'list',
  count,
  avatar = false,
  className,
  style,
}) => {
  const resolvedCount = useMemo(() => {
    if (typeof count === 'number') return count;
    if (type === 'card') return 8;
    if (type === 'table') return 6;
    return 5;
  }, [count, type]);

  return (
    <div className={className} style={style} aria-busy="true" aria-live="polite">
      {type === 'list' && <ListSkeleton count={resolvedCount} avatar={avatar} />}
      {type === 'card' && <CardSkeleton count={resolvedCount} />}
      {type === 'detail' && <DetailSkeleton />}
      {type === 'table' && <TableSkeleton count={resolvedCount} />}
    </div>
  );
};

export default SkeletonCard;
