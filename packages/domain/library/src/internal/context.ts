import type { Database } from '@offscreen/db';
import type {
  AuthorityPort,
  ExecutorContext,
  NamespaceConfig,
} from '../server/access.js';

export type ServiceContext = Readonly<{
  database: Database;
  authority: AuthorityPort;
  executor: ExecutorContext;
  namespaces: readonly NamespaceConfig[];
}>;