import React, { useMemo } from 'react';
import { AlertTriangle, Lightbulb, ShieldCheck } from 'lucide-react';
import type { ReviewReport, ReviewDimension } from './types';

/**
 * Task 26: 自动审片报告卡片
 *
 * 设计意图：在聊天消息流中插入审片报告，展示五维度雷达图、
 * 总体评分（颜色编码）、问题列表与改进建议。
 *
 * 视觉规范（界面设计规范.md）：
 * - 2.2 纯硬色禁令：评分颜色使用 #6FAF9B / #D4A574 / #E85D5D（灰度调和）
 * - 4.2 玻璃质感：卡片背景极轻微半透明 + 柔和阴影
 * - 6.1 60fps：仅 transform / opacity 动画
 * - 6.2 Spring 物理动画：cubic-bezier(0.34, 1.56, 0.64, 1)
 * - 7.1 无边框设计：通过色彩差异与留白界定边界
 *
 * 雷达图：纯 SVG 实现（不依赖 @ant-design/charts），5 轴五边形
 */
interface AutoReviewCardProps {
  report: ReviewReport;
}

/** 评分颜色编码：>=80 绿色 / 60-79 黄色 / <60 红色 */
function getScoreColor(score: number): string {
  if (score >= 80) return '#6FAF9B';
  if (score >= 60) return '#D4A574';
  return '#E85D5D';
}

/** 评分等级文案 */
function getScoreLabel(score: number): string {
  if (score >= 80) return '优秀';
  if (score >= 60) return '合格';
  return '待改进';
}

// ---------- 雷达图子组件 ----------

const RADAR_CENTER = 100;
const RADAR_RADIUS = 68;
const AXIS_COUNT = 5;

/** 计算五边形顶点坐标（从顶部开始顺时针） */
function getAxisPoint(axisIndex: number, radiusRatio: number): { x: number; y: number } {
  const angle = (-90 + (360 / AXIS_COUNT) * axisIndex) * (Math.PI / 180);
  const r = RADAR_RADIUS * radiusRatio;
  return {
    x: RADAR_CENTER + r * Math.cos(angle),
    y: RADAR_CENTER + r * Math.sin(angle),
  };
}

/** 构建多边形 points 字符串 */
function buildPolygonPoints(radiusRatio: number): string {
  return Array.from({ length: AXIS_COUNT }, (_, i) => {
    const p = getAxisPoint(i, radiusRatio);
    return `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
  }).join(' ');
}

/** 维度短名映射 */
const DIMENSION_SHORT_LABELS: Record<string, string> = {
  screenCompliance: '屏幕合规',
  audioClarity: '音频清晰',
  subtitleAccuracy: '字幕准确',
  platformSpec: '平台规范',
  durationQuality: '时长质量',
};

const RadarChart: React.FC<{ dimensions: ReviewDimension[]; color: string }> = ({ dimensions, color }) => {
  // 数据多边形：每个维度的 score (0-100) 映射到半径比例
  const dataPoints = useMemo(() => {
    return dimensions.slice(0, AXIS_COUNT).map((dim, i) => {
      const ratio = Math.max(0.05, Math.min(1, dim.score / 100));
      return getAxisPoint(i, ratio);
    });
  }, [dimensions]);

  const dataPolygon = dataPoints.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');

  return (
    <svg
      viewBox="0 0 200 200"
      width="180"
      height="180"
      role="img"
      aria-label="五维度审片评分雷达图"
      style={{ display: 'block', margin: '0 auto' }}
    >
      {/* 网格：4 层同心五边形（25%/50%/75%/100%） */}
      {[0.25, 0.5, 0.75, 1].map((ratio) => (
        <polygon
          key={ratio}
          points={buildPolygonPoints(ratio)}
          fill="none"
          stroke="rgba(26, 26, 30, 0.08)"
          strokeWidth="1"
        />
      ))}

      {/* 轴线：从中心到每个顶点 */}
      {Array.from({ length: AXIS_COUNT }, (_, i) => {
        const p = getAxisPoint(i, 1);
        return (
          <line
            key={i}
            x1={RADAR_CENTER}
            y1={RADAR_CENTER}
            x2={p.x}
            y2={p.y}
            stroke="rgba(26, 26, 30, 0.06)"
            strokeWidth="1"
          />
        );
      })}

      {/* 数据多边形填充 */}
      <polygon
        points={dataPolygon}
        fill={color}
        fillOpacity="0.15"
        stroke={color}
        strokeWidth="2"
        strokeLinejoin="round"
        style={{
          transition: 'all 400ms cubic-bezier(0.34, 1.56, 0.64, 1)',
        }}
      />

      {/* 数据点圆点 */}
      {dataPoints.map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r="3"
          fill={color}
          style={{
            transition: 'all 400ms cubic-bezier(0.34, 1.56, 0.64, 1)',
          }}
        />
      ))}

      {/* 轴标签 */}
      {dimensions.slice(0, AXIS_COUNT).map((dim, i) => {
        const labelPoint = getAxisPoint(i, 1.22);
        const shortLabel = DIMENSION_SHORT_LABELS[dim.name] || dim.name;
        return (
          <text
            key={i}
            x={labelPoint.x}
            y={labelPoint.y}
            textAnchor="middle"
            dominantBaseline="middle"
            fill="#6B6A66"
            fontSize="9"
            fontWeight="500"
          >
            {shortLabel}
          </text>
        );
      })}
    </svg>
  );
};

// ---------- 主卡片组件 ----------

const AutoReviewCard: React.FC<AutoReviewCardProps> = ({ report }) => {
  const scoreColor = getScoreColor(report.overallScore);
  const scoreLabel = getScoreLabel(report.overallScore);

  // 汇总所有维度的问题与建议
  const allIssues = useMemo(() => {
    return report.dimensions.flatMap((dim) =>
      dim.issues.map((issue) => ({ dimension: dim.name, issue })),
    );
  }, [report.dimensions]);

  const allSuggestions = useMemo(() => {
    return report.dimensions.flatMap((dim) =>
      dim.suggestions.map((s) => ({ dimension: dim.name, suggestion: s })),
    );
  }, [report.dimensions]);

  return (
    <div
      className="sprite-autoreview-card"
      role="article"
      aria-label="自动审片报告"
      style={{ '--review-color': scoreColor } as React.CSSProperties}
    >
      {/* 总体评分 + 雷达图 */}
      <div className="sprite-autoreview-header">
        <div className="sprite-autoreview-score-block">
          <div className="sprite-autoreview-score" style={{ color: scoreColor }}>
            {report.overallScore}
          </div>
          <div className="sprite-autoreview-score-label" style={{ color: scoreColor }}>
            {scoreLabel}
          </div>
          <div className="sprite-autoreview-meta">
            <ShieldCheck size={11} strokeWidth={1.75} />
            <span>{report.platform}</span>
            <span>·</span>
            <span>{report.contentType === 'video' ? '视频' : '图片'}</span>
          </div>
        </div>
        <RadarChart dimensions={report.dimensions} color={scoreColor} />
      </div>

      {/* 摘要 */}
      {report.summary && (
        <div className="sprite-autoreview-summary">{report.summary}</div>
      )}

      {/* 维度评分列表 */}
      <div className="sprite-autoreview-dimensions">
        {report.dimensions.map((dim) => {
          const dimColor = getScoreColor(dim.score);
          return (
            <div key={dim.name} className="sprite-autoreview-dim">
              <div className="sprite-autoreview-dim-header">
                <span className="sprite-autoreview-dim-name">
                  {DIMENSION_SHORT_LABELS[dim.name] || dim.name}
                </span>
                <span className="sprite-autoreview-dim-score" style={{ color: dimColor }}>
                  {dim.score}
                </span>
              </div>
              <div className="sprite-autoreview-dim-bar">
                <div
                  className="sprite-autoreview-dim-bar-fill"
                  style={{ width: `${dim.score}%`, background: dimColor }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* 问题列表 */}
      {allIssues.length > 0 && (
        <div className="sprite-autoreview-section">
          <div className="sprite-autoreview-section-title">
            <AlertTriangle size={12} strokeWidth={2} style={{ color: '#D4A574' }} />
            <span>发现问题（{allIssues.length}）</span>
          </div>
          <ul className="sprite-autoreview-issue-list">
            {allIssues.slice(0, 8).map((item, idx) => (
              <li key={idx} className="sprite-autoreview-issue-item">
                <span className="sprite-autoreview-issue-tag">
                  {DIMENSION_SHORT_LABELS[item.dimension] || item.dimension}
                </span>
                <span>{item.issue}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 改进建议 */}
      {allSuggestions.length > 0 && (
        <div className="sprite-autoreview-section">
          <div className="sprite-autoreview-section-title">
            <Lightbulb size={12} strokeWidth={2} style={{ color: '#6FAF9B' }} />
            <span>改进建议（{allSuggestions.length}）</span>
          </div>
          <ul className="sprite-autoreview-suggestion-list">
            {allSuggestions.slice(0, 8).map((item, idx) => (
              <li key={idx} className="sprite-autoreview-suggestion-item">
                <span>{item.suggestion}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default AutoReviewCard;
