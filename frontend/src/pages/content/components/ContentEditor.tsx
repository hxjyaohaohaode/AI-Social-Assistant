import React from 'react';
import { Input } from 'antd';

const { TextArea } = Input;

interface ContentEditorProps {
  value?: string;
  onChange?: (value: string) => void;
}

const ContentEditor: React.FC<ContentEditorProps> = ({ value, onChange }) => {
  return (
    <TextArea
      value={value}
      onChange={(e) => onChange?.(e.target.value)}
      placeholder="请输入正文内容..."
      autoSize={{ minRows: 8, maxRows: 20 }}
      style={{ fontSize: 14, lineHeight: 1.8 }}
    />
  );
};

export default ContentEditor;
