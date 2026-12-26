/**
 * 缩略图生成服务（P1-10.1 + P1-10.2 实化）
 *
 * 设计意图：
 *   - P1-10.1：图片缩略图，使用 sharp 生成 200x200 webp，替换"复制原图"占位
 *   - P1-10.2：视频缩略图，使用 ffmpeg 抽帧（第 1 秒）+ sharp 处理为 200x200 webp
 *
 * 依赖说明：
 *   - sharp：Node.js 原生图像处理库，预编译二进制，无外部系统依赖
 *   - fluent-ffmpeg：ffmpeg Node.js 绑定，需要 ffmpeg 可执行文件
 *   - ffmpeg-static：提供静态链接的 ffmpeg 二进制，避免依赖系统安装
 *
 * 缩略图规格：
 *   - 尺寸：200x200（cover 模式，保持比例裁剪填充）
 *   - 格式：webp（兼顾质量与体积）
 *   - 质量：默认 80（webp quality 参数）
 *
 * 信息时效：截至 2026-07-30
 */
import { Injectable, Logger } from '@nestjs/common';
import type sharpModule from 'sharp';
import ffmpeg = require('fluent-ffmpeg');
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs/promises';
import { randomUUID } from 'crypto';

// TypeScript 的默认导出类型与 CommonJS 实际导出不同。
const sharp: typeof sharpModule = require('sharp');
const ffmpegStatic: string | null = require('ffmpeg-static');

/** 缩略图尺寸（短边 / 长边均不超过此值，cover 模式裁剪为正方形） */
const THUMBNAIL_SIZE = 200;
/** 缩略图质量（webp quality，0-100） */
const THUMBNAIL_QUALITY = 80;
/** 视频抽帧时间点（秒） */
const VIDEO_FRAME_TIMESTAMP = 1;

@Injectable()
export class ThumbnailService {
    private readonly logger = new Logger(ThumbnailService.name);

    constructor() {
        // 配置 fluent-ffmpeg 使用 ffmpeg-static 提供的二进制路径
        // 避免依赖系统安装 ffmpeg，提升部署一致性
        if (ffmpegStatic) {
            ffmpeg.setFfmpegPath(ffmpegStatic);
        }
    }

    /**
     * 生成图片缩略图（P1-10.1）
     *
     * @param buffer 原图 Buffer
     * @returns 200x200 webp 缩略图 Buffer
     */
    async generateImageThumbnail(buffer: Buffer): Promise<Buffer> {
        try {
            return await sharp(buffer)
                .resize(THUMBNAIL_SIZE, THUMBNAIL_SIZE, {
                    fit: 'cover',
                    position: 'center',
                })
                .webp({ quality: THUMBNAIL_QUALITY })
                .toBuffer();
        } catch (error) {
            this.logger.error(
                `图片缩略图生成失败: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw error;
        }
    }

    /**
     * 生成视频缩略图（P1-10.2）
     *
     * 实现流程：
     *   1. 将视频 Buffer 写入临时文件（ffmpeg 需要文件路径输入）
     *   2. 使用 ffmpeg 抽取第 1 秒帧为 jpeg Buffer
     *   3. 用 sharp 将帧处理为 200x200 webp
     *   4. 清理临时文件
     *
     * @param videoBuffer 视频文件 Buffer
     * @returns 200x200 webp 缩略图 Buffer
     */
    async generateVideoThumbnail(videoBuffer: Buffer): Promise<Buffer> {
        const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'thumb-'));
        const videoPath = path.join(tmpDir, `input-${randomUUID()}.mp4`);
        const framePath = path.join(tmpDir, `frame-${randomUUID()}.jpg`);

        try {
            await fs.writeFile(videoPath, videoBuffer);

            await new Promise<void>((resolve, reject) => {
                ffmpeg(videoPath)
                    .screenshots({
                        timestamps: [VIDEO_FRAME_TIMESTAMP],
                        filename: path.basename(framePath),
                        folder: tmpDir,
                        size: `${THUMBNAIL_SIZE}x${THUMBNAIL_SIZE}`,
                    })
                    .on('end', () => resolve())
                    .on('error', (err: Error) => reject(err));
            });

            const frameBuffer = await fs.readFile(framePath);
            return await sharp(frameBuffer)
                .resize(THUMBNAIL_SIZE, THUMBNAIL_SIZE, {
                    fit: 'cover',
                    position: 'center',
                })
                .webp({ quality: THUMBNAIL_QUALITY })
                .toBuffer();
        } catch (error) {
            this.logger.error(
                `视频缩略图生成失败: ${(error as Error).message}`,
                (error as Error).stack,
            );
            throw error;
        } finally {
            // 清理临时目录，避免磁盘泄漏
            await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {
                /* 临时目录清理失败不影响主流程 */
            });
        }
    }
}
