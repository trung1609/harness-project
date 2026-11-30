import {
  Controller,
  Get,
  Header,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  AuthGuard,
  CsrfGuard,
  Roles,
  RolesGuard,
  type AuthenticatedRequest,
} from '../security/guards.js';
import { ExportsService } from './exports.service.js';

interface ExportResponseLike {
  setHeader(name: string, value: string): void;
  send(body: unknown): void;
}

/**
 * Thin HTTP controller for self-service Word, Excel (CSV), Markdown, JSON, and iCalendar exports.
 */
@Controller('exports')
@UseGuards(AuthGuard, CsrfGuard, RolesGuard)
@Roles('USER', 'ADMIN')
export class ExportsController {
  constructor(private readonly exportsService: ExportsService) {}

  @Get('notes')
  async exportNotes(
    @Req() req: AuthenticatedRequest,
    @Res() res: ExportResponseLike,
    @Query('format') format?: string,
  ) {
    if (format === 'doc' || format === 'word') {
      const doc = await this.exportsService.exportNotesWordDoc(
        req.auth!.account.id,
      );
      res.setHeader('Content-Type', 'application/msword; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="notebook-ghi-chu.doc"',
      );
      res.send(doc);
      return;
    }

    if (format === 'md' || format === 'markdown') {
      const md = await this.exportsService.exportNotesMarkdown(
        req.auth!.account.id,
      );
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="notebook-notes.md"',
      );
      res.send(md);
      return;
    }

    const json = await this.exportsService.exportNotesJson(
      req.auth!.account.id,
    );
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="notebook-notes.json"',
    );
    res.send(json);
  }

  @Get('tasks')
  async exportTasks(
    @Req() req: AuthenticatedRequest,
    @Res() res: ExportResponseLike,
  ) {
    const csv = await this.exportsService.exportTasksCsv(req.auth!.account.id);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="notebook-cong-viec.csv"',
    );
    res.send(csv);
  }

  @Get('report')
  async exportReport(
    @Req() req: AuthenticatedRequest,
    @Res() res: ExportResponseLike,
    @Query('range') range?: string,
  ) {
    const normalizedRange = range === 'month' ? 'month' : 'week';
    const doc = await this.exportsService.exportProductivityReportDoc(
      req.auth!.account.id,
      normalizedRange,
    );
    res.setHeader('Content-Type', 'application/msword; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="notebook-bao-cao-${normalizedRange}.doc"`,
    );
    res.send(doc);
  }

  @Get('calendar.ics')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="notebook-schedule.ics"',
  )
  async exportCalendar(@Req() req: AuthenticatedRequest): Promise<string> {
    return this.exportsService.exportCalendarIcs(req.auth!.account.id);
  }
}
