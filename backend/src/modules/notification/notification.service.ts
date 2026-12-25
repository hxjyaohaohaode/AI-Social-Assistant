import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationEntity } from '../../database/entities/notification.entity';
import { NotificationGateway } from './notification.gateway';

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    @InjectRepository(NotificationEntity)
    private readonly notificationRepo: Repository<NotificationEntity>,
    private readonly notificationGateway: NotificationGateway,
  ) { }

  async create(
    userId: string,
    type: string,
    title: string,
    body: string,
    data?: Record<string, unknown>,
  ): Promise<NotificationEntity> {
    try {
      const notification = this.notificationRepo.create({
        userId,
        type,
        title,
        body,
        data: data || {},
      });
      const saved = await this.notificationRepo.save(notification);
      this.notificationGateway.sendToUser(userId, 'notification', saved);
      return saved;
    } catch (error) {
      this.logger.error(`创建通知失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async findByUser(
    userId: string,
    page = 1,
    limit = 20,
    unreadOnly = false,
  ): Promise<{ items: NotificationEntity[]; total: number }> {
    try {
      const where: Record<string, unknown> = { userId };
      if (unreadOnly) {
        where.isRead = false;
      }
      const [items, total] = await this.notificationRepo.findAndCount({
        where,
        order: { createdAt: 'DESC' },
        skip: (page - 1) * limit,
        take: limit,
      });
      return { items, total };
    } catch (error) {
      this.logger.error(`查询通知列表失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async markAsRead(id: string, userId: string): Promise<NotificationEntity> {
    try {
      const notification = await this.notificationRepo.findOne({
        where: { id, userId },
      });
      if (!notification) {
        throw new NotFoundException('通知不存在');
      }
      notification.isRead = true;
      return this.notificationRepo.save(notification);
    } catch (error) {
      this.logger.error(`标记通知已读失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  async markAllAsRead(userId: string): Promise<void> {
    try {
      await this.notificationRepo.update(
        { userId, isRead: false },
        { isRead: true },
      );
    } catch (error) {
      this.logger.error(`标记全部通知已读失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 统计用户未读通知数量
   * 供侧边栏徽章使用，查询失败返回 0 以保证徽章不阻塞 UI
   */
  async getUnreadCount(userId: string): Promise<number> {
    try {
      return this.notificationRepo.count({
        where: { userId, isRead: false },
      });
    } catch (error) {
      this.logger.error(`查询未读通知数量失败: ${(error as Error).message}`, (error as Error).stack);
      return 0;
    }
  }

  async markRead(id: string, userId: string): Promise<NotificationEntity> {
    return this.markAsRead(id, userId);
  }

  async markAllRead(userId: string): Promise<void> {
    return this.markAllAsRead(userId);
  }

  /**
   * 发送系统告警通知，广播给所有在线用户
   * @param title 告警标题
   * @param body 告警内容
   */
  async sendSystemAlert(title: string, body: string): Promise<void> {
    try {
      this.logger.log(`系统告警: ${title}`);
      this.notificationGateway.broadcast('system_alert', {
        title,
        body,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      this.logger.error(`发送系统告警失败: ${(error as Error).message}`, (error as Error).stack);
    }
  }
}
