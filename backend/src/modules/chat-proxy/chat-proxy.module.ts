import { Module, forwardRef } from '@nestjs/common';
import { ChatProxyController } from './chat-proxy.controller';
import { ChatProxyService } from './chat-proxy.service';
import { ChatProxyPromptService } from './services/chat-proxy-prompt.service';
import { ApiKeysModule } from '../api-keys/api-keys.module';

/**
 * AI 对话代理模块
 *
 * Provider 注册说明：
 *   - ChatProxyService：主服务（协调器），对外暴露给 Controller 使用
 *   - ChatProxyPromptService：提示词构建子服务，仅供 ChatProxyService 内部注入委托调用，
 *     不需要在 exports 中导出（模块外无需直接访问）
 *
 * 循环依赖处理：
 *   本模块依赖 ApiKeysModule（用于查询 DeepSeek 密钥），
 *   而 ApiKeysModule 可能反向依赖本模块，故使用 forwardRef 包装。
 */
@Module({
  imports: [forwardRef(() => ApiKeysModule)],
  controllers: [ChatProxyController],
  providers: [ChatProxyService, ChatProxyPromptService],
})
export class ChatProxyModule {}
