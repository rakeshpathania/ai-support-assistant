import { Module } from '@nestjs/common';
import { KbModule } from '../kb/kb.module';
import { SupportRepository } from '../support/support.repository';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { ConversationRepository } from './conversation.repository';
import { SupportTools } from './tools';

@Module({
  imports: [KbModule],
  controllers: [ChatController],
  providers: [ChatService, ConversationRepository, SupportRepository, SupportTools],
})
export class ChatModule {}
