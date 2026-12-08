import { Module, type DynamicModule } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { DATABASE } from '../../database-token.js';
import { CollectionsController } from './collections.controller.js';
import {
  COLLECTION_OPERATION_DEFAULTS,
  COLLECTION_OPERATIONS,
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
          useValue: { ...COLLECTION_OPERATION_DEFAULTS, ...input.operations },
        },
      ],
    };
  }
}
