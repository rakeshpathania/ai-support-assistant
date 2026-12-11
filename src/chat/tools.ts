import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { KbService } from '../kb/kb.service';
import { RetrievedChunk } from '../kb/kb.types';
import { ToolDefinition } from '../llm/llm.types';
import { SupportRepository } from '../support/support.repository';

export interface Source {
  n: number;
  title: string;
  heading: string;
  source: string;
}

/** Numbers each retrieved passage once per conversation turn so the model can cite it as [n]. */
export class SourceRegistry {
  private readonly byChunk = new Map<string, Source>();

  add(chunk: RetrievedChunk): Source {
    const existing = this.byChunk.get(chunk.chunkId);
    if (existing) return existing;
    const source = { n: this.byChunk.size + 1, title: chunk.title, heading: chunk.heading, source: chunk.source };
    this.byChunk.set(chunk.chunkId, source);
    return source;
  }

  all(): Source[] {
    return [...this.byChunk.values()];
  }
}

export interface ToolContext {
  customerId: string;
  conversationId: string;
  sources: SourceRegistry;
}

export interface ToolOutcome {
  content: string;
  isError: boolean;
}

const searchInput = z.object({
  query: z.string().min(2).max(500).describe('What to look up, phrased as a search query.'),
});
const orderInput = z.object({
  orderId: z
    .string()
    .regex(/^ORD-\d{4,10}$/)
    .describe('Order number in the form ORD-12345, exactly as the customer gave it.'),
});
const ticketInput = z.object({
  subject: z.string().min(3).max(120).describe('One-line summary of the problem.'),
  summary: z
    .string()
    .min(10)
    .max(2000)
    .describe('What the customer needs, what was already tried, and any order or account details they gave.'),
  priority: z.enum(['low', 'normal', 'high']).describe('high only for outages, data loss, security or billing errors.'),
});

interface ToolSpec<S extends z.ZodType> {
  description: string;
  schema: S;
  run(input: z.infer<S>, ctx: ToolContext): Promise<ToolOutcome>;
}

function jsonSchema(schema: z.ZodType): ToolDefinition['input_schema'] {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return rest as ToolDefinition['input_schema'];
}

@Injectable()
export class SupportTools {
  private readonly specs: Record<string, ToolSpec<z.ZodType>>;
  /** Built once, in a fixed order, so the tools prefix stays byte-identical and cacheable. */
  readonly definitions: ToolDefinition[];

  constructor(
    private readonly kb: KbService,
    private readonly support: SupportRepository,
  ) {
    const specs = {
      search_knowledge_base: {
        description:
          'Search the Acme Cloud help center. Use it before answering any question about the product, plans, billing, ' +
          'accounts or policies. Returns numbered passages; cite them as [n]. Search again with different words if the ' +
          'first results do not answer the question.',
        schema: searchInput,
        run: (input: z.infer<typeof searchInput>, ctx: ToolContext) => this.search(input, ctx),
      },
      get_order_status: {
        description:
          "Look up the status of one of the current customer's orders. Only use an order number the customer gave you.",
        schema: orderInput,
        run: (input: z.infer<typeof orderInput>, ctx: ToolContext) => this.order(input, ctx),
      },
      create_support_ticket: {
        description:
          'Open a ticket for the human support team. Use it only when the customer asks for a person or a ticket, or ' +
          'agrees to one after you could not resolve the issue from the help center.',
        schema: ticketInput,
        run: (input: z.infer<typeof ticketInput>, ctx: ToolContext) => this.ticket(input, ctx),
      },
    } satisfies Record<string, ToolSpec<z.ZodType>>;
    this.specs = specs as unknown as Record<string, ToolSpec<z.ZodType>>;
    this.definitions = Object.entries(specs).map(([name, spec]) => ({
      name,
      description: spec.description,
      input_schema: jsonSchema(spec.schema),
      // Stream tool input as it is generated; we validate it ourselves below.
      eager_input_streaming: true,
    }));
  }

  /** Validates the model's input against the tool's schema before running it. */
  async execute(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolOutcome> {
    const spec = this.specs[name];
    if (!spec) return { content: `Unknown tool "${name}".`, isError: true };
    const parsed = spec.schema.safeParse(rawInput);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
      return { content: `Invalid input: ${issues}`, isError: true };
    }
    try {
      return await spec.run(parsed.data, ctx);
    } catch {
      return { content: 'The tool failed unexpectedly. Try again or offer to open a ticket.', isError: true };
    }
  }

  private async search({ query }: z.infer<typeof searchInput>, ctx: ToolContext): Promise<ToolOutcome> {
    const chunks = await this.kb.search(query);
    if (chunks.length === 0) return { content: 'No matching help-center passages.', isError: false };
    const body = chunks
      .map((c) => {
        const s = ctx.sources.add(c);
        return `[${s.n}] ${c.title}${c.heading ? ` > ${c.heading}` : ''}\n${c.content}`;
      })
      .join('\n\n');
    return { content: body, isError: false };
  }

  private async order({ orderId }: z.infer<typeof orderInput>, ctx: ToolContext): Promise<ToolOutcome> {
    const order = await this.support.findOrder(ctx.customerId, orderId);
    if (!order) return { content: `No order ${orderId} was found on this customer's account.`, isError: true };
    return { content: JSON.stringify(order), isError: false };
  }

  private async ticket(input: z.infer<typeof ticketInput>, ctx: ToolContext): Promise<ToolOutcome> {
    const ticketId = await this.support.createTicket({ ...input, customerId: ctx.customerId, conversationId: ctx.conversationId });
    return { content: JSON.stringify({ ticketId, status: 'open' }), isError: false };
  }
}
