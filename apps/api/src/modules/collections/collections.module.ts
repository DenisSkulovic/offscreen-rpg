import { Module, type DynamicModule } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { DATABASE } from '../../host/host.providers.js';
import { CollectionsController } from './collections.controller.js';
import {
  COLLECTION_OPERATIONS,
  createCollectionOperations,
  type CollectionOperations,
} from './collections.providers.js';

@Module({})
export class CollectionsModule {
  static register(input: {
    auth: DynamicModule;
    database: Database;
    /** Replaced only by tests. */
    operations?: Partial<CollectionOperations> | undefined;
  }): DynamicModule {
    return {
      module: CollectionsModule,
      imports: [input.auth],
      controllers: [CollectionsController],
      providers: [
        { provide: DATABASE, useValue: input.database },
        {
          provide: COLLECTION_OPERATIONS,
          useValue: {
            ...createCollectionOperations(
              createDocumentCollectionServices(),
              input.database.db,
            ),
            ...input.operations,
          },
        },
      ],
    };
  }
}
