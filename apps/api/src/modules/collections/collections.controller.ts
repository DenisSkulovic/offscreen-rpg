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
  listCollections,
  previewDocument,
  previewDocuments,
} from '@offscreen/document-collections';
import {
  collectionsQuerySchema,
  documentRangeQuerySchema,
  documentsQuerySchema,
  editionParamSchema,
  type CollectionsQuery,
  type DocumentRangeQuery,
  type DocumentsQuery,
} from '@offscreen/document-collections/schemas';
import { DATABASE } from '../../database-token.js';
import { omit } from '../../http/omit.js';
import { RefusalError } from '../../http/refusal-codes.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';

export const COLLECTION_OPERATIONS = Symbol('COLLECTION_OPERATIONS');
export const COLLECTION_OPERATION_DEFAULTS = {
  listCollections,
  previewDocuments,
  previewDocument,
};
export type CollectionOperations = typeof COLLECTION_OPERATION_DEFAULTS;

const PRIVATE = 'private, no-store';

/** The ordinary catalogue and the exact-edition preview. */
@Controller('collections')
@UseGuards(AuthGuard, OwnerTagGuard)
export class CollectionsController {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(COLLECTION_OPERATIONS)
    private readonly operations: CollectionOperations,
  ) {}

  @Get()
  @Header('Cache-Control', PRIVATE)
  async list(
    @Req() request: AuthenticatedRequest,
    @Query({ schema: collectionsQuerySchema, pipes: [VALIDATE] })
    query: CollectionsQuery,
  ) {
    const result = await this.operations.listCollections(
      this.database.db,
      { userId: request.user.id },
      omit(query, 'usableAsStoryReference'),
    );
    if (result.kind === 'not-available') {
      throw new RefusalError('not_available');
    }
    if (result.kind !== 'ok') throw new RefusalError('invalid_request');
    return omit(result, 'kind');
  }

  @Get(':collectionId/editions/:edition/documents')
  @Header('Cache-Control', PRIVATE)
  async documents(
    @Req() request: AuthenticatedRequest,
    @Param('collectionId', { schema: uuidParam, pipes: [VALIDATE] })
    collectionId: string,
    @Param('edition', { schema: editionParamSchema, pipes: [VALIDATE] })
    edition: number,
    @Query({ schema: documentsQuerySchema, pipes: [VALIDATE] })
    query: DocumentsQuery,
  ) {
    const result = await this.operations.previewDocuments(
      this.database.db,
      { userId: request.user.id },
      { ...query, ref: { collectionId, edition } },
    );
    if (result.kind === 'invalid-cursor') {
      throw new RefusalError('invalid_request');
    }
    if (result.kind !== 'ok') throw new RefusalError('not_available');
    return omit(result, 'kind');
  }

  @Get(':collectionId/editions/:edition/documents/:documentId')
  @Header('Cache-Control', PRIVATE)
  async document(
    @Req() request: AuthenticatedRequest,
    @Param('collectionId', { schema: uuidParam, pipes: [VALIDATE] })
    collectionId: string,
    @Param('edition', { schema: editionParamSchema, pipes: [VALIDATE] })
    edition: number,
    @Param('documentId', { schema: uuidParam, pipes: [VALIDATE] })
    documentId: string,
    @Query({ schema: documentRangeQuerySchema, pipes: [VALIDATE] })
    query: DocumentRangeQuery,
  ) {
    const result = await this.operations.previewDocument(
      this.database.db,
      { userId: request.user.id },
      { ...query, ref: { collectionId, edition }, documentId },
    );
    if (result.kind === 'invalid-range') {
      throw new RefusalError('invalid_request');
    }
    if (result.kind !== 'ok') throw new RefusalError('not_available');
    return omit(result, 'kind');
  }
}
