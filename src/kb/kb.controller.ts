import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiKeyGuard } from '../common/api-key.guard';
import { DemoReadOnlyGuard } from '../common/demo-read-only.guard';
import { IngestDocumentDto } from './dto/ingest-document.dto';
import { SearchQueryDto } from './dto/search-query.dto';
import { KbService } from './kb.service';

@Controller('kb')
@UseGuards(ApiKeyGuard)
export class KbController {
  constructor(private readonly kb: KbService) {}

  @Post('documents')
  @UseGuards(DemoReadOnlyGuard)
  @HttpCode(200)
  ingest(@Body() dto: IngestDocumentDto) {
    return this.kb.ingest(dto);
  }

  @Get('documents')
  list() {
    return this.kb.listDocuments();
  }

  @Delete('documents/:id')
  @UseGuards(DemoReadOnlyGuard)
  @HttpCode(204)
  async remove(@Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    if (!(await this.kb.deleteDocument(id))) throw new NotFoundException();
  }

  /** Debug endpoint: see exactly what the assistant would retrieve for a query. */
  @Get('search')
  async search(@Query() query: SearchQueryDto) {
    const results = await this.kb.search(query.q, query.k);
    return results.map((r) => ({ title: r.title, heading: r.heading, source: r.source, score: r.score, content: r.content }));
  }
}
