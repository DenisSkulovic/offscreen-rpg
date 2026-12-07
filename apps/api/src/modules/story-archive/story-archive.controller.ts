import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Database } from '@offscreen/db';
import {
  readArchiveDocument,
  readArchiveDocuments,
  readDocumentHistory,
} from '@offscreen/story-play';
import {
  archiveDocumentQuerySchema,
  archiveHistoryQuerySchema,
  archiveQuerySchema,
  type ArchiveDocumentQuery,
  type ArchiveHistoryQuery,
  type ArchiveQuery,
} from '@offscreen/story-play/schemas';
import { DATABASE } from '../../database-token.js';
import { omit } from '../../http/omit.js';
import { RefusalError } from '../../http/refusal-codes.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';

export const ARCHIVE_OPERATIONS = Symbol('ARCHIVE_OPERATIONS');
export const ARCHIVE_OPERATION_DEFAULTS = {
  readArchiveDocuments,
  readArchiveDocument,
  readDocumentHistory,
};
export type ArchiveOperations = typeof ARCHIVE_OPERATION_DEFAULTS;

const PRIVATE = 'private, no-store';

/** Member-only archive reads; a denied membership is concealed by the error filter. */
@Controller('stories/:storyId/archive')
@UseGuards(AuthGuard, OwnerTagGuard)
export class StoryArchiveController {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(ARCHIVE_OPERATIONS)
    private readonly operations: ArchiveOperations,
  ) {}

  @Get()
  @Header('Cache-Control', PRIVATE)
  async documents(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Query({ schema: archiveQuerySchema, pipes: [VALIDATE] })
    query: ArchiveQuery,
  ) {
    const result = await this.operations.readArchiveDocuments(
      this.database.db,
      { userId: request.user.id },
      { ...query, storyId },
    );
    if (result.kind === 'invalid-cursor') {
      throw new RefusalError('invalid_request');
    }
    if (result.kind !== 'ok') throw new RefusalError('not_available');
    return omit(result, 'kind');
  }

  @Get(':publicationId/documents/:documentId')
  @Header('Cache-Control', PRIVATE)
  async document(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('publicationId', { schema: uuidParam, pipes: [VALIDATE] })
    publicationId: string,
    @Param('documentId', { schema: uuidParam, pipes: [VALIDATE] })
    documentId: string,
    @Query({ schema: archiveDocumentQuerySchema, pipes: [VALIDATE] })
    { versionId, start, end }: ArchiveDocumentQuery,
  ) {
    // `end` alone is a range from the beginning.
    const range =
      end === undefined
        ? start === undefined
          ? undefined
          : { start }
        : { start: start ?? 0, end };
    const result = await this.operations.readArchiveDocument(
      this.database.db,
      { userId: request.user.id },
      {
        storyId,
        publicationId,
        documentId,
        versionId,
        ...(range && { range }),
      },
    );
    if (result.kind === 'invalid-range') {
      throw new RefusalError('invalid_request');
    }
    if (result.kind !== 'ok') throw new RefusalError('not_available');
    return omit(result, 'kind');
  }

  @Get(':publicationId/documents/:documentId/history')
  @Header('Cache-Control', PRIVATE)
  async history(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('publicationId', { schema: uuidParam, pipes: [VALIDATE] })
    publicationId: string,
    @Param('documentId', { schema: uuidParam, pipes: [VALIDATE] })
    documentId: string,
    @Query({ schema: archiveHistoryQuerySchema, pipes: [VALIDATE] })
    { cursor, limit }: ArchiveHistoryQuery,
  ) {
    const result = await this.operations.readDocumentHistory(
      this.database.db,
      { userId: request.user.id },
      {
        storyId,
        publicationId,
        documentId,
        ...(cursor !== undefined && { beforeEdition: cursor }),
        ...(limit !== undefined && { limit }),
      },
    );
    if (result.kind === 'invalid-cursor') {
      throw new RefusalError('invalid_request');
    }
    if (result.kind !== 'ok') throw new RefusalError('not_available');
    return {
      versions: result.versions,
      ...(result.nextBeforeEdition !== undefined && {
        nextCursor: result.nextBeforeEdition,
      }),
    };
  }
}
