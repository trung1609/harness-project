import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import {
  AuthGuard,
  CsrfGuard,
  Roles,
  RolesGuard,
  type AuthenticatedRequest,
} from '../security/guards.js';
import { EmbeddingsService } from './embeddings.service.js';

/**
 * Exposes the owner's personal knowledge graph across notes, tasks, and tags.
 */
@Controller('knowledge-graph')
@UseGuards(AuthGuard, CsrfGuard, RolesGuard)
@Roles('USER', 'ADMIN')
export class KnowledgeGraphController {
  constructor(private readonly embeddingsService: EmbeddingsService) {}

  @Get()
  async getGraph(@Req() req: AuthenticatedRequest) {
    return this.embeddingsService.getKnowledgeGraph(req.auth!.account.id);
  }
}
