import { Module } from '@nestjs/common';
import { ChatModule } from './chat/chat.module';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { LandingController } from './demo/landing.controller';
import { EmbeddingsModule } from './embeddings/embeddings.module';
import { HealthController } from './health/health.controller';
import { KbModule } from './kb/kb.module';
import { LlmModule } from './llm/llm.module';

@Module({
  imports: [ConfigModule, DatabaseModule, EmbeddingsModule, LlmModule, KbModule, ChatModule],
  controllers: [HealthController, LandingController],
})
export class AppModule {}
