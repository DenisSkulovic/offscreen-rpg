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
import {
  collectionsQuerySchema,
  documentRangeQuerySchema,
  documentsQuerySchema,
  editionParamSchema,
  type CollectionsQuery,
  type DocumentRangeQuery,
  type DocumentsQuery,
} from '@offscreen/document-collections/schemas';
import { z } from 'zod';
import { omit } from '../../http/omit.mapper.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { uuidParam, VALIDATE } from '../../http/validation.pipe.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';
import {
  COLLECTION_OPERATIONS,
  type CollectionOperations,
} from './collections.providers.js';

const PRIVATE = 'private, no-store';

const documentParams = z.object({
  collectionId: uuidParam,
  edition: editionParamSchema,
  documentId: uuidParam,
});
type DocumentParams = z.output<typeof documentParams>;

/** The ordinary catalogue and the exact-edition preview. */
@Controller('collections')
@UseGuards(OwnerTagGuard)
export class CollectionsController {
  constructor(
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
      { userId: request.user.id },
      omit(query, 'usableAsStoryReference'),
    );
    if (result.kind === 'not-available') {
      throw new RefusalError('not_available');
    }
    if (result.kind !== 'ok') {
      throw new RefusalError('invalid_request');
    }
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
      { userId: request.user.id },
      { ...query, ref: { collectionId, edition } },
    );
    if (result.kind === 'invalid-cursor') {
      throw new RefusalError('invalid_request');
    }
    if (result.kind !== 'ok') {
      throw new RefusalError('not_available');
    }
    return omit(result, 'kind');
  }

  @Get(':collectionId/editions/:edition/documents/:documentId')
  @Header('Cache-Control', PRIVATE)
  async document(
    @Req() request: AuthenticatedRequest,
    @Param({ schema: documentParams, pipes: [VALIDATE] })
    { collectionId, edition, documentId }: DocumentParams,
    @Query({ schema: documentRangeQuerySchema, pipes: [VALIDATE] })
    query: DocumentRangeQuery,
  ) {
    const result = await this.operations.previewDocument(
      { userId: request.user.id },
      { ...query, ref: { collectionId, edition }, documentId },
    );
    if (result.kind === 'invalid-range') {
      throw new RefusalError('invalid_request');
    }
    if (result.kind !== 'ok') {
      throw new RefusalError('not_available');
    }
    return omit(result, 'kind');
  }
}
