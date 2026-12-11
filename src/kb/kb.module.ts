import { Module } from '@nestjs/common';
import { KbController } from './kb.controller';
import { KbRepository } from './kb.repository';
import { KbService } from './kb.service';

@Module({
  controllers: [KbController],
  providers: [KbRepository, KbService],
  exports: [KbService],
})
export class KbModule {}
