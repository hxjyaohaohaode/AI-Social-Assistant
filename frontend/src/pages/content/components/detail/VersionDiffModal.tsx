/**
 * VersionDiffModal —— 版本对比 Modal（任务3）
 *
 * 设计意图：
 *   - 在详情页"版本历史" Tab 中点击"对比上一版"按钮触发
 *   - 在主页面顶部点击"版本对比"按钮触发
 *   - 以双栏并排展示两个版本的内容差异
 *
 * 简化实现策略：
 *   - 不引入第三方 diff 库（diff-match-patch 等），避免依赖膨胀
 *   - 采用按行对齐 + 高亮新增/删除行的轻量 diff 视图
 *   - 满足任务3"版本 diff 视图"核心诉求：直观可见两个版本的差异
 *
 * 信息时效：截至 2026-07-19
 */
import React, { useMemo } from 'react';
import { Modal, Tag, Empty, Typography } from 'antd';
import dayjs from 'dayjs';
import type { ContentVersion } from '@/types/content';

const { Text, Paragraph } = Typography;

export interface VersionDiffModalProps {
    open: boolean;
    fromVersion: number;
    toVersion: number;
    versions: ContentVersion[];
    onClose: () => void;
}

/** 轻量 diff 行类型 */
interface DiffLine {
    type: 'same' | 'added' | 'removed';
    content: string;
    lineNum?: number;
}

/**
 * 按行 diff 两段文本。
 *
 * 实现说明：
 *   - 将两个文本按行拆分，使用 LCS（最长公共子序列）求 diff
 *   - 标记新增行（绿色背景）/ 删除行（红色背景）/ 相同行（默认）
 *   - 复杂度 O(n*m)，对小段内容（<1000 行）足够
 */
function diffLines(fromText: string, toText: string): DiffLine[] {
    const fromLines = (fromText || '').split('\n');
    const toLines = (toText || '').split('\n');
    const m = fromLines.length;
    const n = toLines.length;

    // LCS DP 表
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i--) {
        for (let j = n - 1; j >= 0; j--) {
            if (fromLines[i] === toLines[j]) {
                dp[i][j] = dp[i + 1][j + 1] + 1;
            } else {
                dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
            }
        }
    }

    // 回溯生成 diff 行
    const result: DiffLine[] = [];
    let i = 0, j = 0;
    while (i < m && j < n) {
        if (fromLines[i] === toLines[j]) {
            result.push({ type: 'same', content: fromLines[i], lineNum: j + 1 });
            i++; j++;
        } else if (dp[i + 1][j] >= dp[i][j + 1]) {
            result.push({ type: 'removed', content: fromLines[i] });
            i++;
        } else {
            result.push({ type: 'added', content: toLines[j], lineNum: j + 1 });
            j++;
        }
    }
    while (i < m) {
        result.push({ type: 'removed', content: fromLines[i] });
        i++;
    }
    while (j < n) {
        result.push({ type: 'added', content: toLines[j], lineNum: j + 1 });
        j++;
    }
    return result;
}

const VersionDiffModal: React.FC<VersionDiffModalProps> = ({
    open, fromVersion, toVersion, versions, onClose,
}) => {
    const fromV = versions.find((v) => v.versionNumber === fromVersion);
    const toV = versions.find((v) => v.versionNumber === toVersion);

    const diffLinesResult = useMemo(() => {
        if (!fromV || !toV) return [];
        return diffLines(fromV.body ?? '', toV.body ?? '');
    }, [fromV, toV]);

    const renderDiffRow = (line: DiffLine, idx: number) => {
        const bg = line.type === 'added' ? 'rgba(61, 122, 110, 0.10)'
            : line.type === 'removed' ? 'rgba(199, 62, 62, 0.10)'
                : 'transparent';
        const color = line.type === 'added' ? '#3D7A6E'
            : line.type === 'removed' ? '#C73E3E'
                : 'var(--text-color, #1A1A1E)';
        const prefix = line.type === 'added' ? '+ ' : line.type === 'removed' ? '- ' : '  ';
        return (
            <div
                key={idx}
                style={{
                    background: bg,
                    color,
                    padding: '2px 12px',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 12,
                    lineHeight: 1.6,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                }}
            >
                <span style={{ opacity: 0.5, marginRight: 8 }}>{prefix}</span>
                {line.content || ' '}
            </div>
        );
    };

    return (
        <Modal
            title={`版本对比：v${fromVersion} → v${toVersion}`}
            open={open}
            onCancel={onClose}
            footer={null}
            width={900}
            destroyOnClose
        >
            {!fromV || !toV ? (
                <Empty description="未找到对应版本" />
            ) : (
                <div>
                    {/* 元信息对比 */}
                    <div style={{ marginBottom: 16, padding: 12, background: 'rgba(250, 249, 247, 0.6)', borderRadius: 8 }}>
                        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                            <div>
                                <Text type="secondary" style={{ fontSize: 12 }}>v{fromV.versionNumber}</Text>
                                <div style={{ fontSize: 13 }}>
                                    {fromV.changeSummary || '（无变更说明）'}
                                </div>
                                <Text type="secondary" style={{ fontSize: 11 }}>
                                    {dayjs(fromV.createdAt).format('YYYY-MM-DD HH:mm')}
                                </Text>
                            </div>
                            <div>
                                <Tag color="processing">→</Tag>
                            </div>
                            <div>
                                <Text type="secondary" style={{ fontSize: 12 }}>v{toV.versionNumber}</Text>
                                <div style={{ fontSize: 13 }}>
                                    {toV.changeSummary || '（无变更说明）'}
                                </div>
                                <Text type="secondary" style={{ fontSize: 11 }}>
                                    {dayjs(toV.createdAt).format('YYYY-MM-DD HH:mm')}
                                </Text>
                            </div>
                        </div>
                        {(fromV.title !== toV.title) && (
                            <Paragraph style={{ marginTop: 8, marginBottom: 0, fontSize: 12 }}>
                                <Text type="secondary">标题变更：</Text>
                                <Text delete>{fromV.title || '（无标题）'}</Text>
                                <span style={{ margin: '0 6px' }}>→</span>
                                <Text strong>{toV.title || '（无标题）'}</Text>
                            </Paragraph>
                        )}
                    </div>

                    {/* diff 内容 */}
                    <div style={{ border: '1px solid rgba(209, 208, 204, 0.2)', borderRadius: 8, overflow: 'hidden' }}>
                        <div style={{ padding: '6px 12px', background: 'rgba(245, 243, 239, 0.6)', fontSize: 12, color: 'var(--text-secondary)' }}>
                            正文差异
                        </div>
                        <div style={{ maxHeight: 480, overflow: 'auto' }}>
                            {diffLinesResult.length === 0 ? (
                                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-tertiary)' }}>
                                    两个版本的正文均为空
                                </div>
                            ) : diffLinesResult.every((l) => l.type === 'same') ? (
                                <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-tertiary)' }}>
                                    两个版本正文内容相同
                                </div>
                            ) : (
                                diffLinesResult.map(renderDiffRow)
                            )}
                        </div>
                    </div>
                </div>
            )}
        </Modal>
    );
};

export default VersionDiffModal;
