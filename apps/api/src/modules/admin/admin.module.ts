import { Module, type DynamicModule } from '@nestjs/common';
import type { AdminOperationsService } from '@offscreen/admin';
import { ADMIN_OPERATIONS, AdminController } from './admin.controller.js';

/** What the local development entry hands to the app: the staff operations and their own pool. */
export type LocalAdmin = Readonly<{
  operations: AdminOperationsService;
  /** Closes the dedicated `game_admin_allowance` pool. Safe to call twice. */
  close: () => Promise<void>;
}>;

/** Registered only by `admin-dev-main.ts`; otherwise no `/api/admin` route exists. */
@Module({})
export class AdminModule {
  static register(input: {
    auth: DynamicModule;
    operations: AdminOperationsService;
  }): DynamicModule {
    return {
      module: AdminModule,
      imports: [input.auth],
      controllers: [AdminController],
      providers: [{ provide: ADMIN_OPERATIONS, useValue: input.operations }],
    };
  }
}
