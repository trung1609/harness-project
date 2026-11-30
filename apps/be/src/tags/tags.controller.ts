import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ConflictAppException,
  NotFoundAppException,
  ValidationAppException,
} from '../common/exceptions/domain-exceptions.js';
import { ResourceNotFoundError } from '../notes/notes.service.js';
import {
  AuthGuard,
  CsrfGuard,
  Roles,
  RolesGuard,
  type AuthenticatedRequest,
} from '../security/guards.js';
import {
  TagAlreadyExistsError,
  type TagColor,
} from './tags.repository.js';
import { TagsService, VALID_TAG_COLORS } from './tags.service.js';

interface TagBody {
  name?: unknown;
  color?: unknown;
}

function parseTagColor(raw: unknown): TagColor | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !VALID_TAG_COLORS.has(raw as TagColor)) {
    throw new ValidationAppException(
      'color must be blue, emerald, amber, rose, or slate',
    );
  }
  return raw as TagColor;
}

/**
 * Thin HTTP controller for owner-scoped tags.
 */
@Controller('tags')
@UseGuards(AuthGuard, CsrfGuard, RolesGuard)
@Roles('USER', 'ADMIN')
export class TagsController {
  constructor(private readonly tagsService: TagsService) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    const items = await this.tagsService.listTags(req.auth!.account.id);
    return { items };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@Req() req: AuthenticatedRequest, @Body() body: TagBody) {
    if (
      typeof body?.name !== 'string' ||
      !body.name.trim() ||
      body.name.trim().length > 32
    ) {
      throw new ValidationAppException(
        'name is required and must be at most 32 characters',
      );
    }
    const color = parseTagColor(body.color);
    try {
      return await this.tagsService.createTag(req.auth!.account.id, {
        name: body.name.trim(),
        color,
      });
    } catch (error: unknown) {
      if (error instanceof TagAlreadyExistsError) {
        throw new ConflictAppException(error.message, 'TAG_ALREADY_EXISTS');
      }
      throw error;
    }
  }

  @Patch(':tagId')
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('tagId') tagId: string,
    @Body() body: TagBody,
  ) {
    const patch: { name?: string; color?: TagColor } = {};
    if (body?.name !== undefined) {
      if (
        typeof body.name !== 'string' ||
        !body.name.trim() ||
        body.name.trim().length > 32
      ) {
        throw new ValidationAppException(
          'name must be non-empty and at most 32 characters',
        );
      }
      patch.name = body.name.trim();
    }
    if (body?.color !== undefined) {
      patch.color = parseTagColor(body.color);
    }

    try {
      return await this.tagsService.updateTag(
        req.auth!.account.id,
        tagId,
        patch,
      );
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      if (error instanceof TagAlreadyExistsError) {
        throw new ConflictAppException(error.message, 'TAG_ALREADY_EXISTS');
      }
      throw error;
    }
  }

  @Delete(':tagId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('tagId') tagId: string,
  ): Promise<void> {
    try {
      await this.tagsService.deleteTag(req.auth!.account.id, tagId);
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) {
        throw new NotFoundAppException(error.message);
      }
      throw error;
    }
  }
}
