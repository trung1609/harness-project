import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  NotFoundAppException,
  ValidationAppException,
} from '../common/exceptions/domain-exceptions.js';
import { InvalidPaginationError } from '../lists/pagination.js';
import {
  AuthGuard,
  CsrfGuard,
  Roles,
  RolesGuard,
  type AuthenticatedRequest,
} from '../security/guards.js';
import { EmbeddingsService } from './embeddings.service.js';
import { NotesService, ResourceNotFoundError } from './notes.service.js';

interface CreateNoteBody {
  title?: unknown;
  body?: unknown;
  startsAt?: unknown;
}

interface UpdateNoteBody {
  title?: unknown;
  body?: unknown;
  startsAt?: unknown;
  isPinned?: unknown;
  saveRevision?: unknown;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function parseDateInput(value: unknown, fieldName: string): Date {
  if (typeof value !== 'string') {
    throw new ValidationAppException(`${fieldName} must be an ISO timestamp`);
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationAppException(`${fieldName} must be a valid timestamp`);
  }
  return parsed;
}

/**
 * Thin HTTP controller for owned notes CRUD and paginated listing.
 */
@Controller('notes')
@UseGuards(AuthGuard, CsrfGuard, RolesGuard)
@Roles('USER', 'ADMIN')
export class NotesController {
  constructor(
    private readonly notesService: NotesService,
    @Optional() private readonly embeddingsService?: EmbeddingsService,
  ) {}

  @Get()
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
    @Query('tagId') tagId?: string,
  ) {
    if (tagId && !UUID_REGEX.test(tagId)) {
      throw new ValidationAppException('tagId must be a valid UUID');
    }
    try {
      return await this.notesService.listNotes(
        req.auth!.account.id,
        page,
        pageSize,
        {
          q: q?.trim() || undefined,
          tagId: tagId || undefined,
        },
      );
    } catch (error: unknown) {
      if (error instanceof InvalidPaginationError) {
        throw new ValidationAppException(error.message);
      }
      throw error;
    }
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Req() req: AuthenticatedRequest,
    @Body() body: CreateNoteBody,
  ) {
    if (typeof body?.title !== 'string' || !body.title.trim()) {
      throw new ValidationAppException('title is required');
    }
    const noteBody = typeof body.body === 'string' ? body.body : '';
    const startsAt =
      body.startsAt === undefined
        ? new Date()
        : parseDateInput(body.startsAt, 'startsAt');

    return this.notesService.createNote(req.auth!.account.id, {
      title: body.title.trim(),
      body: noteBody,
      startsAt,
    });
  }

  @Get('semantic-search')
  async semanticSearch(
    @Req() req: AuthenticatedRequest,
    @Query('q') q?: string,
    @Query('limit') limitRaw?: string,
  ) {
    if (!q || !q.trim()) {
      return { items: [], semanticEnabled: false };
    }
    let limit = 10;
    if (limitRaw !== undefined) {
      const parsed = Number(limitRaw);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 30) {
        throw new ValidationAppException('limit must be an integer between 1 and 30');
      }
      limit = parsed;
    }
    if (!this.embeddingsService) {
      const fallback = await this.notesService.listNotes(req.auth!.account.id, 1, limit, {
        q: q.trim(),
      });
      return {
        items: fallback.items.map((n) => ({ ...n, score: 1, matchType: 'keyword' as const })),
        semanticEnabled: false,
      };
    }
    return this.embeddingsService.hybridSearch(req.auth!.account.id, q.trim(), limit);
  }

  @Post('reindex-embeddings')
  @HttpCode(HttpStatus.OK)
  async reindexEmbeddings(@Req() req: AuthenticatedRequest) {
    if (!this.embeddingsService) {
      return { indexed: 0, totalChecked: 0 };
    }
    return this.embeddingsService.reindexOwnerNotes(req.auth!.account.id);
  }

  @Get('archived')
  async listArchived(
    @Req() req: AuthenticatedRequest,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    try {
      return await this.notesService.listArchivedNotes(
        req.auth!.account.id,
        page,
        pageSize,
      );
    } catch (error: unknown) {
      if (error instanceof InvalidPaginationError) {
        throw new ValidationAppException(error.message);
      }
      throw error;
    }
  }

  @Delete('archived/permanent')
  @HttpCode(HttpStatus.OK)
  async permanentlyDeleteAllArchived(@Req() req: AuthenticatedRequest) {
    return this.notesService.permanentlyDeleteAllArchivedNotes(
      req.auth!.account.id,
    );
  }

  @Get(':noteId/tasks')
  async listLinkedTasks(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    try {
      return await this.notesService.listLinkedTasks(
        req.auth!.account.id,
        noteId,
        page,
        pageSize,
      );
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      if (error instanceof InvalidPaginationError) {
        throw new ValidationAppException(error.message);
      }
      throw error;
    }
  }

  @Get(':noteId/related')
  async listRelated(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
  ) {
    if (!UUID_REGEX.test(noteId)) {
      throw new ValidationAppException('noteId must be a valid UUID');
    }
    if (!this.embeddingsService) {
      return { items: [] };
    }
    return {
      items: await this.embeddingsService.findRelatedNotes(req.auth!.account.id, noteId, 5),
    };
  }

  @Get(':noteId')
  async getOne(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
  ) {
    try {
      return await this.notesService.getNote(req.auth!.account.id, noteId);
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      throw error;
    }
  }

  @Patch(':noteId')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
    @Body() body: UpdateNoteBody,
  ) {
    const patch: {
      title?: string;
      body?: string;
      startsAt?: Date;
      isPinned?: boolean;
    } = {};
    if (body?.title !== undefined) {
      if (typeof body.title !== 'string' || !body.title.trim()) {
        throw new ValidationAppException('title must be non-empty');
      }
      patch.title = body.title.trim();
    }
    if (body?.body !== undefined) {
      if (typeof body.body !== 'string') {
        throw new ValidationAppException('body must be a string');
      }
      patch.body = body.body;
    }
    if (body?.startsAt !== undefined) {
      patch.startsAt = parseDateInput(body.startsAt, 'startsAt');
    }
    if (body?.isPinned !== undefined) {
      if (typeof body.isPinned !== 'boolean') {
        throw new ValidationAppException('isPinned must be a boolean');
      }
      patch.isPinned = body.isPinned;
    }
    let saveRevision = true;
    if (body?.saveRevision !== undefined) {
      if (typeof body.saveRevision !== 'boolean') {
        throw new ValidationAppException('saveRevision must be a boolean');
      }
      saveRevision = body.saveRevision;
    }

    try {
      return await this.notesService.updateNote(
        req.auth!.account.id,
        noteId,
        patch,
        { saveRevision },
      );
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      throw error;
    }
  }

  @Get(':noteId/revisions')
  async listRevisions(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
  ) {
    try {
      const items = await this.notesService.listRevisions(
        req.auth!.account.id,
        noteId,
      );
      return { items };
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      throw error;
    }
  }

  @Post(':noteId/revisions/:revisionId/restore')
  @HttpCode(HttpStatus.OK)
  async restoreRevision(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
    @Param('revisionId') revisionId: string,
  ) {
    try {
      return await this.notesService.restoreRevision(
        req.auth!.account.id,
        noteId,
        revisionId,
      );
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      throw error;
    }
  }

  @Put(':noteId/tags/:tagId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async attachTag(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
    @Param('tagId') tagId: string,
  ): Promise<void> {
    try {
      await this.notesService.attachTag(req.auth!.account.id, noteId, tagId);
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      throw error;
    }
  }

  @Delete(':noteId/tags/:tagId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async detachTag(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
    @Param('tagId') tagId: string,
  ): Promise<void> {
    try {
      await this.notesService.detachTag(req.auth!.account.id, noteId, tagId);
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      throw error;
    }
  }

  @Delete(':noteId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
  ): Promise<void> {
    try {
      await this.notesService.deleteNote(req.auth!.account.id, noteId);
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      throw error;
    }
  }

  @Post(':noteId/restore')
  @HttpCode(HttpStatus.OK)
  async restore(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
  ) {
    try {
      return await this.notesService.restoreNote(req.auth!.account.id, noteId);
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      throw error;
    }
  }

  @Delete(':noteId/permanent')
  @HttpCode(HttpStatus.NO_CONTENT)
  async permanentlyDelete(
    @Req() req: AuthenticatedRequest,
    @Param('noteId') noteId: string,
  ): Promise<void> {
    try {
      await this.notesService.permanentlyDeleteNote(
        req.auth!.account.id,
        noteId,
      );
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      throw error;
    }
  }
}
