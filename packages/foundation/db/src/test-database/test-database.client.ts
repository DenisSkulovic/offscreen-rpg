import type { Client } from 'pg';
import type { Database, Db } from '../connection/database.client';
import type { LoginUrls, TestLogin } from './test-server.rules';

/** What a test receives. Not built. */
export interface TestDatabase {
  readonly db: Db;
  readonly owner: Db;
  readonly admin: Client;
  readonly urls: LoginUrls;
  migrate(upTo?: string): Promise<void>;
  openClient(login: TestLogin): Promise<Client>;
  openDatabase(login: TestLogin): Database;
  waitUntilBlocked(sessions?: number): Promise<void>;
  close(): Promise<void>;
}
