import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFileSync } from 'child_process';
import { existsSync, writeFileSync, unlinkSync, mkdirSync } from 'fs';
import { join, resolve } from 'path';
import { randomUUID } from 'crypto';
import { TtsService } from './tts.service';

const ffmpegPath: string = require('ffmpeg-static') || 'ffmpeg';

export interface VideoPostProcessOptions {
  /** 输入视频 URL 或本地路径 */
  inputVideoUrl: string;
  /** 输出格式 */
  outputFormat?: 'mp4' | 'mov' | 'webm';
  /** 目标分辨率（宽x高，如"1080x1920"） */
  targetResolution?: string;
  /** 字幕配置 */
  subtitles?: Array<{ text: string; start: number; end: number }>;
  /** 背景音乐 URL */
  bgmUrl?: string;
  /** BGM 音量 (0-1) */
  bgmVolume?: number;
  /** 主音量 (0-1) */
  mainVolume?: number;
  /** 水印文本或图片 URL */
  watermark?: string;
  /** 水印位置 */
  watermarkPosition?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center';
  /** 转场效果 */
  transition?: 'fade' | 'slide' | 'none';
  /** 视频裁剪 (start_time,duration，如"0,15"表示从0秒开始取15秒) */
  trim?: string;
  /** 视频比特率（如"2M"） */
  videoBitrate?: string;
  /** 音频比特率（如"128k"） */
  audioBitrate?: string;
  /** 帧率 */
  fps?: number;
  /** 是否静音原视频 */
  muteOriginal?: boolean;
}

export interface VideoPostProcessResult {
  /** 输出视频 URL */
  outputUrl: string;
  /** 输出本地路径 */
  outputPath: string;
  /** 视频时长（秒） */
  duration: number;
  /** 文件大小（字节） */
  fileSize: number;
  /** 处理耗时（毫秒） */
  processingTime: number;
}

/** 平台分辨率预设 */
const PLATFORM_RESOLUTIONS: Record<string, string> = {
  douyin: '1080x1920',
  xiaohongshu: '1080x1440',
  wechat_channel: '1920x1080',
  bilibili: '1920x1080',
  kuaishou: '1080x1920',
};

/** 平台时长限制（秒） */
const PLATFORM_DURATION_LIMITS: Record<string, number> = {
  douyin: 300,
  xiaohongshu: 300,
  wechat_channel: 1800,
  bilibili: 3600,
  kuaishou: 600,
};

@Injectable()
export class VideoPostProcessingService {
  private readonly logger = new Logger(VideoPostProcessingService.name);
  private readonly tempDir: string;
  private ffmpegAvailable: boolean;

  constructor(
    private readonly configService: ConfigService,
    private readonly ttsService: TtsService,
  ) {
    this.tempDir = this.configService.get<string>('VIDEO_TEMP_DIR', join(process.cwd(), 'temp', 'video-processing'));
    if (!existsSync(this.tempDir)) {
      mkdirSync(this.tempDir, { recursive: true });
    }
    this.ffmpegAvailable = this.checkFfmpeg();
  }

  /** 视频后处理主入口 */
  async process(options: VideoPostProcessOptions): Promise<VideoPostProcessResult> {
    const startTime = Date.now();
    const taskId = randomUUID();
    const outputFormat = options.outputFormat || 'mp4';
    const outputPath = join(this.tempDir, `${taskId}.${outputFormat}`);

    this.logger.log(`开始视频后处理: taskId=${taskId}, format=${outputFormat}`);

    try {
      if (!this.ffmpegAvailable) {
        throw new Error('FFmpeg 不可用，请确保系统已安装 FFmpeg');
      }

      // 下载输入视频到本地（如果是 URL）
      const localInput = await this.ensureLocalFile(options.inputVideoUrl, taskId);

      // 构建 FFmpeg 过滤链
      const filters: string[] = [];
      const outputOptions: string[] = [];

      // 1. 分辨率适配
      if (options.targetResolution) {
        const resolution = PLATFORM_RESOLUTIONS[options.targetResolution] || options.targetResolution;
        const [w, h] = resolution.split('x');
        filters.push(`scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`);
      }

      // 2. 字幕叠加
      if (options.subtitles?.length) {
        const srtPath = await this.generateSrtFile(options.subtitles, taskId);
        filters.push(`subtitles=${srtPath.replace(/\\/g, '/').replace(/:/g, '\\:')}:force_style='FontSize=24,Alignment=2'`);
      }

      // 3. BGM 混音
      if (options.bgmUrl) {
        const bgmLocal = await this.ensureLocalFile(options.bgmUrl, `${taskId}_bgm`);
        const bgmVol = options.bgmVolume ?? 0.3;
        const mainVol = options.mainVolume ?? (options.muteOriginal ? 0 : 0.7);

        if (options.muteOriginal) {
          filters.push(`[0:a]volume=0[a0]`);
        }

        // 使用 amovie + amix 进行混音
        // 简化：先设置音频输入
      }

      // 4. 水印
      if (options.watermark) {
        const posMap: Record<string, string> = {
          'top-left': '10:10',
          'top-right': 'W-w-10:10',
          'bottom-left': '10:H-h-10',
          'bottom-right': 'W-w-10:H-h-10',
          'center': '(W-w)/2:(H-h)/2',
        };
        const pos = posMap[options.watermarkPosition || 'bottom-right'];
        if (options.watermark.match(/^https?:\/\//)) {
          filters.push(`movie=${options.watermark}[wm];[0:v][wm]overlay=${pos}`);
        } else {
          filters.push(`drawtext=text='${options.watermark}':x=${pos}:fontsize=24:fontcolor=white@0.6:box=1:boxcolor=black@0.3`);
        }
      }

      // 5. 帧率
      if (options.fps) {
        filters.push(`fps=${options.fps}`);
      }

      // 6. 比特率
      if (options.videoBitrate) {
        outputOptions.push(`-b:v`, options.videoBitrate);
      }
      if (options.audioBitrate) {
        outputOptions.push(`-b:a`, options.audioBitrate);
      }

      // 构建 FFmpeg 命令
      const filterComplex = filters.length > 0 ? ['-filter_complex', filters.join(',')] : [];
      const args = [
        '-y', '-i', localInput,
        ...filterComplex,
        ...outputOptions,
        '-c:v', 'libx264',
        '-c:a', 'aac',
        '-preset', 'medium',
        outputPath,
      ];

      // 7. 裁剪
      if (options.trim) {
        args.splice(1, 0, '-ss', options.trim.split(',')[0], '-t', options.trim.split(',')[1]);
      }

      // 执行 FFmpeg
      this.logger.log(`执行 FFmpeg: ffmpeg ${args.join(' ').substring(0, 200)}...`);
      execFileSync(ffmpegPath, args, {
        timeout: 300000,
        stdio: 'pipe',
      });

      const processingTime = Date.now() - startTime;
      const { size: fileSize } = require('fs').statSync(outputPath);

      // 获取视频时长
      let duration = 0;
      try {
        const probeOutput = execFileSync(
          'ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outputPath],
          { timeout: 10000, stdio: 'pipe' },
        ).toString().trim();
        duration = parseFloat(probeOutput) || 0;
      } catch {
        this.logger.warn('无法获取视频时长');
      }

      this.logger.log(`视频后处理完成: taskId=${taskId}, duration=${duration}s, size=${fileSize}bytes, time=${processingTime}ms`);

      return {
        outputUrl: `file://${outputPath}`,
        outputPath,
        duration,
        fileSize,
        processingTime,
      };
    } catch (error) {
      this.logger.error(`视频后处理失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /** 平台适配处理 */
  async processForPlatform(
    options: VideoPostProcessOptions & { platform: string },
  ): Promise<VideoPostProcessResult> {
    const platform = options.platform;
    const resolution = options.targetResolution || PLATFORM_RESOLUTIONS[platform] || '1080x1920';
    const maxDuration = PLATFORM_DURATION_LIMITS[platform] || 300;

    return this.process({
      ...options,
      targetResolution: resolution,
    });
  }

  /** 拼接多个视频片段 */
  async concatVideos(
    segments: Array<{ url: string; duration: number; transition?: string }>,
    outputFormat: 'mp4' | 'mov' = 'mp4',
    bgmUrl?: string,
  ): Promise<VideoPostProcessResult> {
    const taskId = randomUUID();
    const startTime = Date.now();
    const outputPath = join(this.tempDir, `${taskId}_concat.${outputFormat}`);

    try {
      if (!this.ffmpegAvailable) {
        throw new Error('FFmpeg 不可用');
      }

      // 下载所有片段到本地
      const localSegments: string[] = [];
      for (const seg of segments) {
        const local = await this.ensureLocalFile(seg.url, `${taskId}_seg_${localSegments.length}`);
        localSegments.push(local);
      }

      // 创建 concat 文件列表
      const concatListPath = join(this.tempDir, `${taskId}_concat.txt`);
      const concatContent = localSegments.map((s) => `file '${s.replace(/\\/g, '/')}'`).join('\n');
      writeFileSync(concatListPath, concatContent, 'utf-8');

      const args = [
        '-y', '-f', 'concat', '-safe', '0', '-i', concatListPath,
        '-c:v', 'libx264', '-c:a', 'aac', '-preset', 'medium',
        outputPath,
      ];

      // BGM 混合
      if (bgmUrl) {
        const bgmLocal = await this.ensureLocalFile(bgmUrl, `${taskId}_bgm`);
        // 简化处理：直接覆盖音频
        args.splice(1, 0, '-stream_loop', '-1', '-i', bgmLocal);
        args.push('-filter_complex', '[0:a]volume=0.5[a0];[1:a]volume=0.3[a1];[a0][a1]amix=inputs=2:duration=first');
      }

      execFileSync(ffmpegPath, args, {
        timeout: 300000,
        stdio: 'pipe',
      });

      // 清理临时文件
      try { unlinkSync(concatListPath); } catch {}

      const processingTime = Date.now() - startTime;
      const { size: fileSize } = require('fs').statSync(outputPath);

      let duration = 0;
      try {
        const probeOutput = execFileSync(
          'ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outputPath],
          { timeout: 10000, stdio: 'pipe' },
        ).toString().trim();
        duration = parseFloat(probeOutput) || 0;
      } catch {}

      return {
        outputUrl: `file://${outputPath}`,
        outputPath,
        duration,
        fileSize,
        processingTime,
      };
    } catch (error) {
      this.logger.error(`视频拼接失败: ${(error as Error).message}`);
      throw error;
    }
  }

  /** 检查 FFmpeg 是否可用 */
  private checkFfmpeg(): boolean {
    try {
      execFileSync(ffmpegPath, ['-version'], { timeout: 5000, stdio: 'pipe' });
      this.logger.log('FFmpeg 可用');
      return true;
    } catch {
      this.logger.warn('FFmpeg 不可用，视频后处理功能将受限。请安装 FFmpeg: https://ffmpeg.org/download.html');
      return false;
    }
  }

  /** 确保文件在本地可用（URL → 下载到临时目录） */
  private async ensureLocalFile(url: string, prefix: string): Promise<string> {
    if (!url.startsWith('http')) {
      // 本地文件路径
      if (existsSync(url)) return url;
      throw new Error(`文件不存在: ${url}`);
    }

    // 对于 HTTP URL，使用临时位置
    const ext = url.split('.').pop()?.split('?')[0] || 'mp4';
    const localPath = join(this.tempDir, `${prefix}.${ext}`);

    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`下载失败: ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      writeFileSync(localPath, buffer);
      return localPath;
    } catch (error) {
      this.logger.error(`文件下载失败: ${url}, ${(error as Error).message}`);
      throw error;
    }
  }

  /** 生成 SRT 字幕文件 */
  private async generateSrtFile(
    subtitles: Array<{ text: string; start: number; end: number }>,
    taskId: string,
  ): Promise<string> {
    const srtPath = join(this.tempDir, `${taskId}_subs.srt`);
    const srtContent = subtitles
      .map((sub, i) => {
        const start = this.formatSrtTime(sub.start);
        const end = this.formatSrtTime(sub.end);
        return `${i + 1}\n${start} --> ${end}\n${sub.text}\n`;
      })
      .join('\n');
    writeFileSync(srtPath, srtContent, 'utf-8');
    return srtPath;
  }

  /** 格式化 SRT 时间 */
  private formatSrtTime(seconds: number): string {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  }
}
