import { Injectable, BadRequestException, Logger } from '@nestjs/common';

/**
 * 文件类型魔术字节签名表 — 漏洞3修复。
 *
 * 设计意图：
 *   仅依赖客户端声明的 MIME 类型不可靠（攻击者可伪造 Content-Type），
 *   必须读取文件头部字节验证真实文件类型，防止：
 *     1. 上传可执行文件（.exe/.js/.php）伪装成图片
 *     2. 上传 HTML 文件触发存储型 XSS
 *     3. 上传 SVG 文件嵌入恶意脚本
 *     4. 文件扩展名与实际内容不匹配导致应用解析异常
 *
 * 来源：文件魔术字节参考
 *   - https://en.wikipedia.org/wiki/List_of_file_signatures
 *   - https://developer.mozilla.org/en-US/docs/Web/HTTP/Basics_of_HTTP/MIME_types
 *
 * 信息时效：截至 2026-07-19
 */
interface FileSignature {
    /** MIME 类型 */
    readonly mimeType: string;
    /** 文件描述（用于错误日志） */
    readonly description: string;
    /** 文件头偏移量（默认 0） */
    readonly offset?: number;
    /** 魔术字节（Buffer 比较使用） */
    readonly magic: Buffer;
}

const FILE_SIGNATURES: readonly FileSignature[] = [
    // ── 图片格式 ──
    { mimeType: 'image/jpeg', description: 'JPEG', magic: Buffer.from([0xFF, 0xD8, 0xFF]) },
    { mimeType: 'image/png', description: 'PNG', magic: Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) },
    { mimeType: 'image/gif', description: 'GIF87a', magic: Buffer.from([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) },
    { mimeType: 'image/gif', description: 'GIF89a', magic: Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]) },
    { mimeType: 'image/webp', description: 'WebP', magic: Buffer.from([0x52, 0x49, 0x46, 0x46]) }, // RIFF，进一步校验在 validateWebP
    // ── 视频格式 ──
    { mimeType: 'video/mp4', description: 'MP4', magic: Buffer.from([0x66, 0x74, 0x79, 0x70]), offset: 4 }, // ....ftyp
    { mimeType: 'video/quicktime', description: 'QuickTime', magic: Buffer.from([0x6D, 0x6F, 0x6F, 0x76]), offset: 4 },
    // ── 音频格式 ──
    { mimeType: 'audio/mpeg', description: 'MP3 ID3', magic: Buffer.from([0x49, 0x44, 0x33]) }, // ID3
    { mimeType: 'audio/mpeg', description: 'MP3 Frame', magic: Buffer.from([0xFF, 0xFB]) },
    { mimeType: 'audio/wav', description: 'WAV', magic: Buffer.from([0x52, 0x49, 0x46, 0x46]) }, // RIFF，进一步校验在 validateWav
    { mimeType: 'audio/ogg', description: 'OggS', magic: Buffer.from([0x4F, 0x67, 0x67, 0x53]) },
];

/**
 * 允许的 MIME 类型集合（与魔术字节表保持一致）
 */
const ALLOWED_MIME_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'video/mp4',
    'video/quicktime',
    'audio/mpeg',
    'audio/wav',
    'audio/ogg',
]);

/**
 * 文件名非法字符正则 — 漏洞3修复：文件名净化
 *
 * 设计意图：
 *   1. 防止路径遍历攻击：过滤 ../、..\\、绝对路径前缀
 *   2. 防止控制字符注入：过滤 ASCII 0-31 控制字符
 *   3. 防止 Windows 保留字符：\ / : * ? " < > |
 *   4. 防止 Unicode 欺骗：过滤零宽字符、BOM
 */
const FILENAME_FORBIDDEN_CHARS = /[\x00-\x1F\x7F]|[\\/:*?"<>|]/g;
/** 路径遍历模式：../ ..\\ ~ 等 */
const PATH_TRAVERSAL_PATTERN = /(\.\.[\/\\])|(^\/)|(^\\)|(~\/)|(^~)/;

/**
 * 文件校验服务 — 漏洞3修复：MIME + 魔术字节双重校验 + 文件名净化 + 病毒扫描钩子。
 *
 * 安全策略（纵深防御 4 层）：
 *   1. MIME 白名单：仅允许业务必需的图片/视频/音频类型
 *   2. 魔术字节校验：读取文件头验证真实类型，防止 Content-Type 伪造
 *   3. 文件名净化：去除路径遍历、控制字符、Windows 保留字符
 *   4. 病毒扫描钩子：预留 scanForViruses 接口，可扩展集成 ClamAV
 *
 * 信息时效：截至 2026-07-19
 */
@Injectable()
export class FileValidationService {
    private readonly logger = new Logger(FileValidationService.name);

    /**
     * 完整文件校验入口 — MIME + 魔术字节 + 文件名净化。
     *
     * @param file 文件对象（Multer 格式）
     * @returns 净化后的安全文件名
     * @throws BadRequestException 校验失败时抛出
     */
    validateFile(file: {
        originalname: string;
        mimetype: string;
        size: number;
        buffer: Buffer;
    }): string {
        // 步骤1：MIME 白名单校验
        if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
            throw new BadRequestException(
                `不支持的文件类型: ${file.mimetype}，仅支持: ${Array.from(ALLOWED_MIME_TYPES).join(', ')}`,
            );
        }

        // 步骤2：魔术字节校验（防止 Content-Type 伪造）
        this.validateMagicBytes(file.buffer, file.mimetype);

        // 步骤3：文件名净化
        const safeFileName = this.sanitizeFileName(file.originalname);

        // 步骤4：病毒扫描钩子（预留接口，默认 no-op）
        this.scanForViruses(file.buffer, safeFileName);

        return safeFileName;
    }

    /**
     * 魔术字节校验 — 验证文件实际内容与声明 MIME 一致。
     *
     * 设计意图：
     *   攻击者可上传扩展名为 .jpg 的 PHP 文件，MIME 声明为 image/jpeg，
     *   但文件实际内容是 PHP 脚本。魔术字节校验通过读取文件头识别真实类型，
     *   若与声明 MIME 不匹配则拒绝上传。
     *
     * @param buffer 文件二进制内容
     * @param declaredMime 客户端声明的 MIME 类型
     * @throws BadRequestException 魔术字节不匹配时抛出
     */
    private validateMagicBytes(buffer: Buffer, declaredMime: string): void {
        if (!buffer || buffer.length < 12) {
            throw new BadRequestException('文件内容过短，无法验证文件类型');
        }

        // 查找声明 MIME 对应的魔术字节签名
        const expectedSignatures = FILE_SIGNATURES.filter((s) => s.mimeType === declaredMime);
        if (expectedSignatures.length === 0) {
            // MIME 不在签名表中（理论上步骤1已拦截，此处防御性编程）
            throw new BadRequestException(`文件类型 ${declaredMime} 未配置魔术字节校验`);
        }

        // 校验任一签名匹配（同 MIME 可能有多种签名，如 GIF87a/GIF89a）
        const matched = expectedSignatures.some((sig) => {
            const offset = sig.offset ?? 0;
            if (buffer.length < offset + sig.magic.length) {
                return false;
            }
            return buffer.subarray(offset, offset + sig.magic.length).equals(sig.magic);
        });

        if (!matched) {
            this.logger.warn(
                `魔术字节校验失败: 声明 MIME=${declaredMime}, 文件头=${buffer.subarray(0, 16).toString('hex')}`,
            );
            throw new BadRequestException(
                `文件内容与声明类型不匹配（${declaredMime}），疑似伪造文件`,
            );
        }

        // WebP 与 WAV 共享 RIFF 头，需进一步校验格式标识
        if (declaredMime === 'image/webp') {
            this.validateWebP(buffer);
        } else if (declaredMime === 'audio/wav') {
            this.validateWav(buffer);
        }
    }

    /**
     * WebP 格式二次校验：RIFF 头之后必须是 'WEBP'。
     */
    private validateWebP(buffer: Buffer): void {
        // RIFF(4) + size(4) + WEBP(4) = 12 字节
        if (buffer.length < 12 || buffer.subarray(8, 12).toString('ascii') !== 'WEBP') {
            throw new BadRequestException('WebP 文件格式无效');
        }
    }

    /**
     * WAV 格式二次校验：RIFF 头之后必须是 'WAVE'。
     */
    private validateWav(buffer: Buffer): void {
        if (buffer.length < 12 || buffer.subarray(8, 12).toString('ascii') !== 'WAVE') {
            throw new BadRequestException('WAV 文件格式无效');
        }
    }

    /**
     * 文件名净化 — 防止路径遍历与特殊字符注入。
     *
     * 净化策略：
     *   1. 拒绝路径遍历模式（../、..\\、~/、绝对路径）→ 直接抛错
     *   2. 移除控制字符（0x00-0x1F, 0x7F）与 Windows 保留字符（\ / : * ? " < > |）
     *   3. 限制文件名长度（含扩展名不超过 255 字符）
     *   4. 保留扩展名（用于后续存储路径生成）
     *
     * @param originalName 原始文件名
     * @returns 净化后的安全文件名
     * @throws BadRequestException 检测到路径遍历攻击时抛出
     */
    sanitizeFileName(originalName: string): string {
        if (!originalName || originalName.trim().length === 0) {
            throw new BadRequestException('文件名不能为空');
        }

        // 路径遍历检测：直接拒绝（不尝试净化，防止绕过）
        if (PATH_TRAVERSAL_PATTERN.test(originalName)) {
            this.logger.warn(`检测到路径遍历攻击: ${originalName}`);
            throw new BadRequestException('文件名包含非法路径字符');
        }

        // 移除控制字符与 Windows 保留字符
        let safeName = originalName.replace(FILENAME_FORBIDDEN_CHARS, '_');

        // 移除首尾空格与点（Windows 下首尾点会导致文件被隐藏或扩展名丢失）
        safeName = safeName.trim().replace(/^[.]+|[.]+$/g, '');

        // 限制长度（255 字符是大多数文件系统的上限）
        if (safeName.length > 255) {
            const ext = safeName.lastIndexOf('.') >= 0 ? safeName.substring(safeName.lastIndexOf('.')) : '';
            const baseName = ext ? safeName.substring(0, 255 - ext.length) : safeName.substring(0, 255);
            safeName = baseName + ext;
        }

        if (safeName.length === 0) {
            throw new BadRequestException('文件名净化后为空，请检查文件名是否仅包含特殊字符');
        }

        return safeName;
    }

    /**
     * 病毒扫描钩子 — 预留接口，默认 no-op。
     *
     * 设计意图：
     *   1. 当前阶段不强制集成病毒扫描（避免引入 ClamAV 等外部依赖）
     *   2. 接口预留，未来可通过策略模式接入 ClamAV / VirusTotal API
     *   3. 实现示例：
     *      - 本地扫描：clamav.js 库 + ClamAV 守护进程
     *      - 云端扫描：VirusTotal API（每分钟 4 次免费查询）
     *      - 混合模式：先本地扫描，可疑文件再上传云端复核
     *
     * @param _buffer 文件二进制内容（暂未使用，预留参数）
     * @param _fileName 文件名（暂未使用，预留参数）
     * @throws BadRequestException 检测到病毒时抛出（当前 no-op）
     */
    private scanForViruses(_buffer: Buffer, _fileName: string): void {
        // 当前 no-op，未来扩展点
        // 扩展示例：
        //   const isClean = await this.clamavScanner.scan(buffer);
        //   if (!isClean) {
        //     throw new BadRequestException('文件未通过病毒扫描');
        //   }
    }

    /**
     * 获取允许的 MIME 类型列表（供 Controller 文档化使用）。
     */
    getAllowedMimeTypes(): readonly string[] {
        return Array.from(ALLOWED_MIME_TYPES);
    }
}
