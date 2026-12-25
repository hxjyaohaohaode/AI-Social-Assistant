import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { PlatformAccountEntity } from '../entities/platform-account.entity';
import { SecurityService } from './security.service';

@Injectable()
export class AccountSyncService {
  private readonly logger = new Logger(AccountSyncService.name);

  constructor(
    @InjectRepository(PlatformAccountEntity)
    private readonly accountRepo: Repository<PlatformAccountEntity>,
    private readonly httpService: HttpService,
    private readonly securityService: SecurityService,
    private readonly configService: ConfigService,
  ) {}

  async syncAccount(accountId: string): Promise<Record<string, unknown>> {
    const account = await this.accountRepo.findOne({ where: { id: accountId } });
    if (!account) {
      throw new Error('账号不存在');
    }

    try {
      if (account.platform === 'douyin' && account.accessToken) {
        return await this.syncDouyinAccount(account);
      }

      if (account.platform === 'wechat_channel' && account.cookieData) {
        return await this.syncWechatChannelAccount(account);
      }

      if (account.platform === 'xiaohongshu' && account.cookieData) {
        return await this.syncXiaohongshuAccount(account);
      }

      if (account.cookieData) {
        account.lastSyncAt = new Date();
        await this.accountRepo.save(account);
        return {
          accountId: account.id,
          platform: account.platform,
          message: 'Cookie账号已记录状态',
          syncedAt: account.lastSyncAt,
        };
      }

      return {
        accountId: account.id,
        platform: account.platform,
        message: '该账号无有效授权凭证，无法同步数据',
      };
    } catch (error) {
      // 2026-08-23 P2 语义修复：同步失败不再刷新 lastSyncAt——
      // lastSyncAt 表示"最后一次成功同步"，失败也刷新会让健康度检测
      // （"最近 7 天有同步"）误判失效账号为健康。成功路径各自已写入。
      this.logger.error(`同步账号数据失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  private async syncDouyinAccount(account: PlatformAccountEntity): Promise<Record<string, unknown>> {
    const accessToken = this.securityService.decrypt(account.accessToken);
    const openId = account.platformUserId;

    let userInfo: Record<string, unknown> = {};
    let fansData: Record<string, unknown> = {};

    try {
      const userInfoRes = await firstValueFrom(
        this.httpService.get('https://open.douyin.com/user/info/', {
          params: { open_id: openId, access_token: accessToken },
          headers: { 'Content-Type': 'application/json' },
          timeout: 10000,
        }),
      );

      const body = userInfoRes.data?.data;
      if (body && body.error_code === 0) {
        userInfo = {
          nickname: body.nickname,
          avatar: body.avatar,
          signature: body.signature,
          follower_count: body.follower_count,
          following_count: body.following_count,
          aweme_count: body.aweme_count,
          total_favorited: body.total_favorited,
          favoriting_count: body.favoriting_count,
          city: body.city,
          province: body.province,
          country: body.country,
        };
      }
    } catch (err) {
      this.logger.warn(`抖音用户信息获取失败: ${(err as Error).message}`);
    }

    try {
      const fansRes = await firstValueFrom(
        this.httpService.get('https://open.douyin.com/api/douyin/v1/user/fans_data/', {
          params: { open_id: openId },
          headers: {
            'access-token': accessToken,
            'Content-Type': 'application/json',
          },
          timeout: 10000,
        }),
      );

      const fBody = fansRes.data?.data;
      if (fBody && fBody.error_code === 0 && fBody.fans_data) {
        fansData = {
          all_fans_num: fBody.fans_data.all_fans_num,
          gender_distributions: fBody.fans_data.gender_distributions,
          age_distributions: fBody.fans_data.age_distributions,
          geographical_distributions: fBody.fans_data.geographical_distributions,
          device_distributions: fBody.fans_data.device_distributions,
          interest_distributions: fBody.fans_data.interest_distributions,
          flow_contributions: fBody.fans_data.flow_contributions,
        };
      }
    } catch (err) {
      this.logger.warn(`抖音粉丝数据获取失败: ${(err as Error).message}`);
    }

    if (userInfo.nickname) {
      account.displayName = (userInfo.nickname as string) || account.displayName;
      account.avatarUrl = (userInfo.avatar as string) || account.avatarUrl;
      account.platformUsername = (userInfo.nickname as string) || account.platformUsername;
      account.followerCount = (userInfo.follower_count as number) ?? account.followerCount;
      account.metadata = {
        ...account.metadata,
        followingCount: userInfo.following_count as number,
        totalFavorited: userInfo.total_favorited as number,
        awemeCount: userInfo.aweme_count as number,
        signature: userInfo.signature as string,
        city: userInfo.city as string,
        province: userInfo.province as string,
        fansData,
        lastSyncUserInfo: userInfo,
      };
    }

    account.lastSyncAt = new Date();
    await this.accountRepo.save(account);

    return {
      accountId: account.id,
      platform: 'douyin',
      message: '同步成功',
      userInfo,
      fansData,
      syncedAt: account.lastSyncAt,
    };
  }

  private async syncWechatChannelAccount(account: PlatformAccountEntity): Promise<Record<string, unknown>> {
    try {
      const appId = this.configService.get<string>('WECHAT_APP_ID', '');
      const appSecret = this.configService.get<string>('WECHAT_APP_SECRET', '');

      if (!appId || !appSecret) {
        return {
          accountId: account.id,
          platform: 'wechat_channel',
          message: '微信视频号API未配置。请在系统设置中配置WECHAT_APP_ID和WECHAT_APP_SECRET，或在.env文件中设置。',
        };
      }

      const tokenRes = await firstValueFrom(
        this.httpService.get('https://api.weixin.qq.com/cgi-bin/token', {
          params: {
            grant_type: 'client_credential',
            appid: appId,
            secret: appSecret,
          },
          timeout: 10000,
        }),
      );

      const accessToken = tokenRes.data?.access_token;
      if (!accessToken) {
        this.logger.warn(`微信获取access_token失败: ${JSON.stringify(tokenRes.data)}`);
        return {
          accountId: account.id,
          platform: 'wechat_channel',
          message: `微信access_token获取失败: ${tokenRes.data?.errmsg || '未知错误'}`,
        };
      }

      const finderRes = await firstValueFrom(
        this.httpService.post(
          `https://api.weixin.qq.com/channels/finderlive/get_finder_attr_by_appid?access_token=${accessToken}`,
          {},
          {
            headers: { 'Content-Type': 'application/json' },
            timeout: 10000,
          },
        ),
      );

      const finderData = finderRes.data;
      if (finderData.errcode !== 0) {
        this.logger.warn(`微信视频号信息获取失败: ${finderData.errmsg}`);
        return {
          accountId: account.id,
          platform: 'wechat_channel',
          message: `视频号信息获取失败: ${finderData.errmsg}。请确保已在视频号助手中开启"开放能力"。`,
        };
      }

      const attr = finderData.finder_attr;
      if (attr) {
        account.followerCount = attr.fans_count ?? account.followerCount;
        account.displayName = attr.nickname || account.displayName;
        account.platformUsername = attr.nickname || account.platformUsername;
        account.platformUserId = attr.uniq_id || account.platformUserId;
        account.metadata = {
          ...account.metadata,
          uniqId: attr.uniq_id,
        };
      }

      account.lastSyncAt = new Date();
      await this.accountRepo.save(account);

      return {
        accountId: account.id,
        platform: 'wechat_channel',
        message: '同步成功',
        finderAttr: attr,
        syncedAt: account.lastSyncAt,
      };
    } catch (error) {
      this.logger.error(`微信视频号同步失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  private async syncXiaohongshuAccount(account: PlatformAccountEntity): Promise<Record<string, unknown>> {
    try {
      const encryptedCookie = account.cookieData;
      this.logger.log(`开始同步小红书账号, cookie长度: ${encryptedCookie?.length || 0}`);

      const cookieData = this.securityService.decrypt(encryptedCookie);

      if (!cookieData) {
        return {
          accountId: account.id,
          platform: 'xiaohongshu',
          message: 'Cookie解密后为空，请重新绑定',
        };
      }

      this.logger.log(`Cookie解密后长度: ${cookieData.length}`);

      const cookies = this.parseXiaohongshuCookies(cookieData);
      const cookiePairs = Object.entries(cookies).map(([k, v]) => `${k}=${v}`);
      const cookieHeader = cookiePairs.join('; ');

      this.logger.log(
        `Cookie解析: 共${cookiePairs.length}个键值对, web_session=${cookies['web_session'] ? '有' : '无'}, a1=${cookies['a1'] ? '有' : '无'}`,
      );

      let profileData: Record<string, unknown> = {};

      try {
        const headers: Record<string, string> = {
          'Cookie': cookieHeader,
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json, text/plain, */*',
          'Referer': 'https://creator.xiaohongshu.com/',
          'Origin': 'https://creator.xiaohongshu.com',
        };

        const profileRes = await firstValueFrom(
          this.httpService.get('https://creator.xiaohongshu.com/web_api/api/jgcreator/user/profile', {
            headers,
            timeout: 15000,
          }),
        );

        const resBody = profileRes.data;
        this.logger.log(`小红书API响应状态: ${profileRes.status}, 数据keys: ${resBody ? Object.keys(resBody).join(',') : 'null'}`);

        let pData: Record<string, unknown> | undefined;

        if (resBody?.data && typeof resBody.data === 'object' && !Array.isArray(resBody.data)) {
           pData = resBody.data as Record<string, unknown>;
           this.logger.log(`响应路径: body.data, keys: ${Object.keys(pData!).join(',')}`);
         } else if (resBody?.user && typeof resBody.user === 'object' && !Array.isArray(resBody.user)) {
           pData = resBody.user as Record<string, unknown>;
           this.logger.log(`响应路径: body.user, keys: ${Object.keys(pData!).join(',')}`);
         } else if (resBody?.code !== undefined && resBody?.msg) {
           this.logger.warn(`小红书API返回业务错误: ${JSON.stringify(resBody).substring(0, 200)}`);
         } else if (resBody && typeof resBody === 'object' && !Array.isArray(resBody) && (resBody.nickname || resBody.nick_name)) {
           pData = resBody as Record<string, unknown>;
           this.logger.log(`响应路径: body(flat), keys: ${Object.keys(pData!).join(',')}`);
         }

        if (pData) {
          profileData = {
            nickname: pData.nickname || pData.nick_name || pData.name,
            avatar: pData.avatar || pData.avatar_url || pData.image || pData.imageb,
            fans: pData.fans || pData.fans_count || pData.follower_count,
            follows: pData.follows || pData.following_count,
            notes: pData.notes || pData.note_count || pData.note,
            collected: pData.collected || pData.collected_count,
            gender: pData.gender,
            desc: pData.desc || pData.description || pData.bio,
            age: pData.age,
          };
          this.logger.log(`提取资料: nickname=${profileData.nickname}, fans=${profileData.fans}`);
        } else {
          this.logger.warn(`无法从小红书响应中提取用户数据, 原始响应前500字符: ${JSON.stringify(resBody).substring(0, 500)}`);
        }
      } catch (err) {
        this.logger.warn(`小红书API请求失败: ${(err as Error).message}`);
      }

      if (profileData.nickname) {
        account.displayName = (profileData.nickname as string) || account.displayName;
        account.avatarUrl = (profileData.avatar as string) || account.avatarUrl;
        account.platformUsername = (profileData.nickname as string) || account.platformUsername;
        account.followerCount = (profileData.fans as number) ?? account.followerCount;
        account.metadata = {
          ...account.metadata,
          follows: profileData.follows,
          notes: profileData.notes,
          collected: profileData.collected,
          desc: profileData.desc,
          gender: profileData.gender,
        };
      }

      account.lastSyncAt = new Date();
      await this.accountRepo.save(account);

      return {
        accountId: account.id,
        platform: 'xiaohongshu',
        message: profileData.nickname ? '同步成功' : `未获取到用户数据（API请求完成但数据路径不匹配）`,
        profileData,
        syncedAt: account.lastSyncAt,
      };
    } catch (error) {
      this.logger.error(`小红书同步失败: ${(error as Error).message}`, (error as Error).stack);
      throw error;
    }
  }

  /**
   * 检测Cookie是否可能已过期（基于常见过期标识）
   */
  async checkCookieValid(accountId: string): Promise<{ valid: boolean; message: string }> {
    const account = await this.accountRepo.findOne({ where: { id: accountId } });
    if (!account || !account.cookieData) {
      return { valid: false, message: '账号无Cookie数据' };
    }

    try {
      const cookieData = this.securityService.decrypt(account.cookieData);

      if (account.platform === 'xiaohongshu') {
        const cookies = this.parseXiaohongshuCookies(cookieData);
        const cookieHeader = Object.entries(cookies)
          .map(([k, v]) => `${k}=${v}`)
          .join('; ');

        const testRes = await firstValueFrom(
          this.httpService.get('https://creator.xiaohongshu.com/web_api/api/jgcreator/user/profile', {
            headers: {
              'Cookie': cookieHeader,
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              'Accept': 'application/json',
              'Referer': 'https://creator.xiaohongshu.com/',
            },
            timeout: 10000,
            validateStatus: () => true,
          }),
        );

        if (testRes.status === 401 || testRes.status === 403) {
          return { valid: false, message: 'Cookie已过期，请重新绑定' };
        }
        if (testRes.status === 302) {
          return { valid: false, message: 'Cookie已失效，需要重新登录' };
        }

        const body = testRes.data;
        if (typeof body === 'string' && body.includes('<!doctype html')) {
          return {
            valid: true,
            message: 'Cookie有效，但小红书启用了浏览器验证(formula-runtime)，数据同步需手动填写',
          };
        }

        return { valid: true, message: 'Cookie有效' };
      }

      if (account.platform === 'wechat_channel') {
        const cookies = this.parseXiaohongshuCookies(cookieData);
        const cookieHeader = Object.entries(cookies)
          .map(([k, v]) => `${k}=${v}`)
          .join('; ');

        const testRes = await firstValueFrom(
          this.httpService.get('https://channels.weixin.qq.com/web/api/user/info', {
            headers: {
              'Cookie': cookieHeader,
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            },
            timeout: 10000,
            validateStatus: () => true,
          }),
        );

        if (testRes.status === 401 || testRes.status === 302) {
          return { valid: false, message: 'Cookie已过期，请重新绑定' };
        }
        return { valid: true, message: 'Cookie有效' };
      }

      return { valid: true, message: '无需Cookie验证（OAuth模式）' };
    } catch (error) {
      this.logger.error(`Cookie检测失败: ${(error as Error).message}`);
      return { valid: false, message: 'Cookie验证请求失败' };
    }
  }

  async syncAllAccounts(): Promise<{ synced: number; failed: number; details: Record<string, unknown>[] }> {
    const accounts = await this.accountRepo.find({
      where: { accountStatus: 'active' },
    });
    let synced = 0;
    let failed = 0;
    const details: Record<string, unknown>[] = [];
    for (const account of accounts) {
      try {
        const result = await this.syncAccount(account.id);
        synced++;
        details.push({ accountId: account.id, status: 'success', result });
      } catch (err) {
        failed++;
        details.push({
          accountId: account.id,
          status: 'failed',
          error: (err as Error).message,
        });
      }
    }
    return { synced, failed, details };
  }

  private parseXiaohongshuCookies(cookieString: string): Record<string, string> {
    const cookies: Record<string, string> = {};
    const parts = cookieString.split(/[;,]\s*/);
    for (const part of parts) {
      const eqIndex = part.indexOf('=');
      if (eqIndex > 0) {
        const key = part.substring(0, eqIndex).trim();
        const value = part.substring(eqIndex + 1).trim();
        cookies[key] = value;
      }
    }
    return cookies;
  }
}
