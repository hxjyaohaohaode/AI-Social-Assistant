import React, { useState, useEffect } from 'react';
import './index.css';

export interface Folder3DProps {
  /** 文件夹主色，默认使用主色 #4A6FA5 */
  color?: string;
  /** 尺寸缩放因子，默认 1 */
  size?: number;
  /** 文件夹内的纸张内容（最多 3 个） */
  items?: React.ReactNode[];
  /** 额外类名 */
  className?: string;
  /** 文件夹标签文字 */
  label?: string;
  /** 点击回调（设置后不再自动开合，由外部控制） */
  onClick?: () => void;
}

/** 将十六进制颜色按百分比变暗 */
function darkenColor(hex: string, percent: number): string {
  let color = hex.startsWith('#') ? hex.slice(1) : hex;
  if (color.length === 3) {
    color = color
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const num = parseInt(color, 16);
  let r = (num >> 16) & 0xff;
  let g = (num >> 8) & 0xff;
  let b = num & 0xff;
  r = Math.max(0, Math.min(255, Math.floor(r * (1 - percent))));
  g = Math.max(0, Math.min(255, Math.floor(g * (1 - percent))));
  b = Math.max(0, Math.min(255, Math.floor(b * (1 - percent))));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
}

interface PaperOffset {
  x: number;
  y: number;
}

/**
 * 3D 文件夹开合组件
 *
 * 点击文件夹可展开/收起，展开时纸张从文件夹中飞出并支持磁吸跟随鼠标。
 * 用于素材管理分类展示。
 * 遵守 prefers-reduced-motion 偏好，降级为无过渡。
 */
const Folder3D: React.FC<Folder3DProps> = ({
  color = '#4A6FA5',
  size = 1,
  items = [],
  className = '',
  label,
  onClick,
}) => {
  const maxItems = 3;
  const papers: (React.ReactNode | null)[] = items.slice(0, maxItems);
  while (papers.length < maxItems) {
    papers.push(null);
  }

  const [open, setOpen] = useState(false);
  const [paperOffsets, setPaperOffsets] = useState<PaperOffset[]>(
    Array.from({ length: maxItems }, () => ({ x: 0, y: 0 })),
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const folderBackColor = darkenColor(color, 0.08);
  const paper1 = darkenColor('#FAF9F7', 0.1);
  const paper2 = darkenColor('#FAF9F7', 0.05);
  const paper3 = '#FAF9F7';

  const handleClick = () => {
    if (onClick) {
      onClick();
    } else {
      setOpen((prev) => !prev);
      if (open) {
        setPaperOffsets(Array.from({ length: maxItems }, () => ({ x: 0, y: 0 })));
      }
    }
  };

  const handlePaperMouseMove = (e: React.MouseEvent<HTMLDivElement>, index: number) => {
    if (!open || prefersReducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const offsetX = (e.clientX - centerX) * 0.15;
    const offsetY = (e.clientY - centerY) * 0.15;
    setPaperOffsets((prev) => {
      const newOffsets = [...prev];
      newOffsets[index] = { x: offsetX, y: offsetY };
      return newOffsets;
    });
  };

  const handlePaperMouseLeave = (index: number) => {
    setPaperOffsets((prev) => {
      const newOffsets = [...prev];
      newOffsets[index] = { x: 0, y: 0 };
      return newOffsets;
    });
  };

  const folderStyle = {
    '--folder-color': color,
    '--folder-back-color': folderBackColor,
    '--paper-1': paper1,
    '--paper-2': paper2,
    '--paper-3': paper3,
  } as React.CSSProperties;

  const folderClassName = `folder-3d ${open ? 'open' : ''}`.trim();
  const scaleStyle: React.CSSProperties = { transform: `scale(${size})` };

  return (
    <div className={`folder-3d-container ${className}`}>
      <div style={scaleStyle}>
        <div
          className={folderClassName}
          style={{
            ...folderStyle,
            transition: prefersReducedMotion ? 'none' : undefined,
          }}
          onClick={handleClick}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleClick();
            }
          }}
          tabIndex={0}
          role="button"
          aria-expanded={open}
          aria-label={label ? (open ? `收起${label}` : `展开${label}`) : open ? '关闭文件夹' : '打开文件夹'}
        >
          <div className="folder-3d__back">
            {papers.map((item, i) => (
              <div
                key={i}
                className={`folder-3d-paper folder-3d-paper-${i + 1}`}
                onMouseMove={(e) => handlePaperMouseMove(e, i)}
                onMouseLeave={() => handlePaperMouseLeave(i)}
                style={
                  open
                    ? ({
                        '--magnet-x': `${paperOffsets[i]?.x ?? 0}px`,
                        '--magnet-y': `${paperOffsets[i]?.y ?? 0}px`,
                      } as React.CSSProperties)
                    : {}
                }
              >
                {item}
              </div>
            ))}
            <div className="folder-3d__front" />
            <div className="folder-3d__front folder-3d__right" />
          </div>
        </div>
      </div>
      {label && <div className="folder-3d-label">{label}</div>}
    </div>
  );
};

export default Folder3D;
