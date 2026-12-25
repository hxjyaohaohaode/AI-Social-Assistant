import React from 'react';
import { Tag } from 'antd';

interface AccountHealthBadgeProps {
  score: number;
}

const AccountHealthBadge: React.FC<AccountHealthBadgeProps> = ({ score }) => {
  const getColor = (): string => {
    if (score >= 80) return 'green';
    if (score >= 60) return 'orange';
    return 'red';
  };

  const getLabel = (): string => {
    if (score >= 80) return '健康';
    if (score >= 60) return '一般';
    return '异常';
  };

  return <Tag color={getColor()}>{score}分 · {getLabel()}</Tag>;
};

export default AccountHealthBadge;
