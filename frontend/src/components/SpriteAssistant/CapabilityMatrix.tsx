import React, { useMemo } from 'react';
import { Dropdown } from 'antd';
import type { MenuProps } from 'antd';
import { Layers } from 'lucide-react';
import { CAPABILITY_MATRIX, CATEGORY_LABELS } from './constants';
import type { CapabilityCategory, CapabilityItem } from './types';

/**
 * 任务10：能力矩阵 UI
 *
 * 设计意图：在助手头部展示能力切换入口，用户可点击切换能力模式。
 * 4 类 × 4 项 = 16 项能力，按类别分组展示。
 *
 * 视觉：浮动无边框按钮 + 下拉面板（纸张质感 + 无边框）
 */
interface CapabilityMatrixProps {
  /** 当前选中能力类别（用于高亮） */
  selectedCategory: CapabilityCategory | null;
  /** 当前选中具体能力 id */
  selectedCapabilityId: string | null;
  /** 选择回调 */
  onSelect: (item: CapabilityItem) => void;
}

const CATEGORY_ORDER: CapabilityCategory[] = ['query', 'create', 'operate', 'analyze'];

const CapabilityMatrix: React.FC<CapabilityMatrixProps> = ({
  selectedCategory,
  selectedCapabilityId,
  onSelect,
}) => {
  const menuItems = useMemo<NonNullable<MenuProps['items']>>(() => {
    return CATEGORY_ORDER.map((category) => {
      const items = CAPABILITY_MATRIX.filter((c) => c.category === category);
      return {
        key: category,
        label: (
          <div className="sprite-capability-group">
            <div className="sprite-capability-group-title">{CATEGORY_LABELS[category]}</div>
            {items.map((item) => (
              <div
                key={item.id}
                className={`sprite-capability-item ${selectedCapabilityId === item.id ? 'is-selected' : ''}`}
                onClick={() => onSelect(item)}
              >
                {item.label}
              </div>
            ))}
          </div>
        ),
      };
    });
  }, [selectedCapabilityId, onSelect]);

  return (
    <Dropdown
      menu={{ items: menuItems }}
      trigger={['click']}
      placement="bottomRight"
      getPopupContainer={() => document.getElementById('sprite-dropdown-portal') || document.body}
      overlayClassName="sprite-capability-overlay"
    >
      <button
        type="button"
        className={`sprite-toolbar-button ${selectedCategory ? 'is-active' : ''}`}
        title="能力矩阵"
        aria-label="切换能力"
        aria-haspopup="menu"
      >
        <Layers size={16} strokeWidth={1.75} />
      </button>
    </Dropdown>
  );
};

export default CapabilityMatrix;
