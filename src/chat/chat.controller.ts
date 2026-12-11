import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiKeyGuard } from '../common/api-key.guard';
import { CustomerId } from '../common/customer-id';
import { ChatEvent } from './chat.events';
import { ChatService } from './chat.service';
import { ChatRequestDto } from './dto/chat-request.dto';

@Controller('chat')
@UseGuards(ApiKeyGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  /** Streams the answer as Server-Sent Events. */
  @Post()
  async stream(
    @CustomerId() customerId: string,
    @Body() dto: ChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    // Resolve the conversation first so a 404 is a normal JSON error, not a broken stream.
    const conversation = await this.chat.open(customerId, dto.conversationId);

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abort.abort();
    });
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 15_000);

    const send = (event: ChatEvent): void => {
      if (res.writableEnded) return;
      const { type, ...data } = event;
      res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await this.chat.runTurn(conversation, dto.message, send, abort.signal);
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  }

  @Get('conversations/:id')
  transcript(@CustomerId() customerId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.chat.transcript(customerId, id);
  }
}
