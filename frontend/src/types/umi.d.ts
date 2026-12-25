declare module 'umi' {
  export function useAccess(): {
    canAdmin: boolean;
    canOperate: boolean;
    canEdit: boolean;
    canAnalyze: boolean;
    canView: boolean;
  };
}

// 静态资源模块声明（.umi/typings.d.ts 被 tsconfig exclude，此处补齐）
declare module '*.svg' {
  import * as React from 'react';
  export const ReactComponent: React.FunctionComponent<React.SVGProps<SVGSVGElement> & { title?: string }>;
  const src: string;
  export default src;
}
declare module '*.png' {
  const src: string;
  export default src;
}
declare module '*.jpg' {
  const src: string;
  export default src;
}
declare module '*.jpeg' {
  const src: string;
  export default src;
}
declare module '*.gif' {
  const src: string;
  export default src;
}
declare module '*.webp' {
  const src: string;
  export default src;
}
