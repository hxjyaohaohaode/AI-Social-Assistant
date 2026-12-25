import React, { useMemo, useState } from 'react';
import { App, Collapse } from 'antd';
import { Copy, Check, Phone, Mail, MessageCircle, StickyNote, UserRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * 线索联系方式结构化渲染（inbox 视觉重构）
 *
 * 数据契约：后端 contact_info 为 string（可能存 JSON 字符串，见 types/leads.ts 注释）。
 * 渲染策略：
 *   1. JSON.parse 成功且为对象 → 常见键（phone/wechat/email/name/note 等）映射中文标签
 *      + lucide 图标 + 单值复制按钮；未知键折叠进「其他信息」。
 *   2. 解析失败 → 按原文展示 + 复制按钮（不丢信息）。
 */

/** 常见键 → 中文标签 + 图标（键名大小写不敏感） */
const KNOWN_FIELDS: Record<string, { label: string; icon: LucideIcon }> = {
  phone: { label: '手机号', icon: Phone },
  tel: { label: '电话', icon: Phone },
  mobile: { label: '手机号', icon: Phone },
  wechat: { label: '微信', icon: MessageCircle },
  wx: { label: '微信', icon: MessageCircle },
  email: { label: '邮箱', icon: Mail },
  mail: { label: '邮箱', icon: Mail },
  name: { label: '姓名', icon: UserRound },
  username: { label: '昵称', icon: UserRound },
  nickname: { label: '昵称', icon: UserRound },
  note: { label: '备注', icon: StickyNote },
  remark: { label: '备注', icon: StickyNote },
};

interface ContactEntry {
  key: string;
  value: string;
}

/** 解析为已知/未知两组条目；text 非 null 表示原文兜底展示 */
function parseContact(raw: string): { known: ContactEntry[]; extra: ContactEntry[]; text: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { known: [], extra: [], text: null };
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { known: [], extra: [], text: typeof parsed === 'string' ? parsed : trimmed };
    }
    const known: ContactEntry[] = [];
    const extra: ContactEntry[] = [];
    Object.entries(parsed as Record<string, unknown>).forEach(([k, v]) => {
      const value =
        typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
          ? String(v)
          : JSON.stringify(v);
      if (!value) return;
      const field = KNOWN_FIELDS[k.toLowerCase()];
      if (field) known.push({ key: k, value });
      else extra.push({ key: k, value });
    });
    return { known, extra, text: null };
  } catch {
    // 非 JSON 原文（例如用户直接粘贴的一段话）
    return { known: [], extra: [], text: trimmed };
  }
}

const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '8px 12px',
  borderRadius: 10,
  background: 'var(--color-bg-elevated, #f2f1ed)',
  marginBottom: 6,
};

const CopyButton: React.FC<{ value: string; label: string }> = ({ value, label }) => {
  const { message } = App.useApp();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      message.success(`${label}已复制`);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      message.error('复制失败，请手动选择复制');
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`复制${label}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        border: 'none',
        background: 'transparent',
        color: copied ? '#3d7a6e' : 'var(--color-text-secondary, #6b6a66)',
        cursor: 'pointer',
        fontSize: 12,
        padding: '4px 8px',
        borderRadius: 8,
        transition: 'color 150ms var(--spring-medium), background 150ms var(--spring-medium)',
      }}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? '已复制' : '复制'}
    </button>
  );
};

const ContactRow: React.FC<{ label: string; value: string; icon: LucideIcon }> = ({ label, value, icon: Icon }) => (
  <div style={rowStyle}>
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, color: 'var(--color-text-primary, #1a1a1e)' }}>
      <Icon size={14} color="#4a6fa5" />
      <span style={{ fontSize: 12, color: 'var(--color-text-secondary, #6b6a66)', flexShrink: 0 }}>{label}</span>
      <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</span>
    </span>
    <CopyButton value={value} label={label} />
  </div>
);

const LeadContactInfo: React.FC<{ raw?: string }> = ({ raw }) => {
  const { known, extra, text } = useMemo(() => (raw ? parseContact(raw) : { known: [], extra: [], text: null }), [raw]);

  if (!raw || (!text && known.length === 0 && extra.length === 0)) return null;

  return (
    <div>
      {known.map((entry) => {
        const field = KNOWN_FIELDS[entry.key.toLowerCase()];
        return <ContactRow key={entry.key} label={field.label} value={entry.value} icon={field.icon} />;
      })}
      {text !== null && <ContactRow label="内容" value={text} icon={StickyNote} />}
      {extra.length > 0 && (
        <Collapse
          ghost
          size="small"
          items={[
            {
              key: 'extra',
              label: <span style={{ fontSize: 12, color: 'var(--color-text-tertiary, #8e8d89)' }}>其他信息（{extra.length}）</span>,
              children: extra.map((entry) => (
                <ContactRow key={entry.key} label={entry.key} value={entry.value} icon={StickyNote} />
              )),
            },
          ]}
        />
      )}
    </div>
  );
};

export default LeadContactInfo;
