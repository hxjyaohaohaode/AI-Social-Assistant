/**
 * Blob 下载工具（矩阵账号导出 CSV 场景）
 *
 * 设计意图：将"创建临时 a 标签触发下载并清理"的逻辑从业务 hook 中抽离，
 *   1. 减少 useMatrixAccounts 的代码体积；
 *   2. 复用下载逻辑，避免散落多处。
 */

/**
 * 触发浏览器下载给定的 Blob 数据
 *
 * @param blob 待下载的二进制数据
 * @param filename 下载文件名（含扩展名）
 */
export const downloadBlob = (blob: Blob, filename: string): void => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};
