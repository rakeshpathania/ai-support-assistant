import { Controller, Get, Header, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, AppConfig } from '../config/config';
import { chatWidgetHtml } from './chat-widget';
import { renderLanding } from './landing';

/** GET / : a chat box plus copy-paste examples, for people opening the demo URL. */
@Controller()
export class LandingController {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  index(@Req() req: Request): string {
    return renderLanding(
      {
        title: 'AI Support Assistant',
        tagline:
          'A customer support assistant that answers from a help center (hybrid pgvector and keyword search), streams its answer, cites the articles it used, and can look up the customer’s orders or open a ticket. NestJS, PostgreSQL with pgvector, Claude.',
        repo: 'https://github.com/rakeshpathania/ai-support-assistant',
        extraHtml: chatWidgetHtml(this.config.llm.provider),
        sections: [
          {
            heading: 'Or from the command line',
            text: 'The answer streams as Server-Sent Events. The demo API key is public; x-customer-id is the signed-in customer.',
            code: `curl -N {{BASE}}/chat -H 'content-type: application/json' \\
  -H 'x-api-key: {{KEY}}' -H 'x-customer-id: cust_alice' \\
  -d '{"message":"Where is my order ORD-10042?"}'`,
          },
          {
            heading: 'See what retrieval finds',
            code: `curl -s '{{BASE}}/kb/search?q=refund%20policy&k=3' -H 'x-api-key: {{KEY}}'`,
          },
        ],
      },
      req,
    );
  }
}
