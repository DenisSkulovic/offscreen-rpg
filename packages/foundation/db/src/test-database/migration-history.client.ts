import type { MigrationHistory } from './migration-history.rules';

export class MigrationHistoryClient {
  constructor(readonly folder: string) {}

  read(_upTo?: string): MigrationHistory {
    throw new Error('not built');
  }
}
