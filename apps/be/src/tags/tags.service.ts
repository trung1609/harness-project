import { ResourceNotFoundError } from '../notes/notes.service.js';
import type { TagColor, TagRecord, TagsRepository } from './tags.repository.js';

export const VALID_TAG_COLORS = new Set<TagColor>([
  'blue',
  'emerald',
  'amber',
  'rose',
  'slate',
]);

/**
 * Application service for owner-scoped tags.
 */
export class TagsService {
  constructor(private readonly tags: TagsRepository) {}

  async listTags(ownerId: string): Promise<TagRecord[]> {
    return this.tags.listOwned(ownerId);
  }

  async createTag(
    ownerId: string,
    input: { name: string; color?: TagColor },
  ): Promise<TagRecord> {
    return this.tags.create(ownerId, {
      name: input.name.trim(),
      color: input.color ?? 'blue',
    });
  }

  async updateTag(
    ownerId: string,
    tagId: string,
    patch: { name?: string; color?: TagColor },
  ): Promise<TagRecord> {
    const updated = await this.tags.updateOwned(ownerId, tagId, {
      name: patch.name?.trim(),
      color: patch.color,
    });
    if (!updated) {
      throw new ResourceNotFoundError('Tag');
    }
    return updated;
  }

  async deleteTag(ownerId: string, tagId: string): Promise<void> {
    const deleted = await this.tags.deleteOwned(ownerId, tagId);
    if (!deleted) {
      throw new ResourceNotFoundError('Tag');
    }
  }
}
