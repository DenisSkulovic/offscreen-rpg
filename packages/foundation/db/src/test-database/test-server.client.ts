import { Client } from 'pg';
import type { MigrationService } from '../migrations/migration.service.js';
import type { MigrationHistoryClient } from './migration-history.client.js';
import { nameTemplate } from './migration-history.rules.js';
import type { MigrationHistory } from './migration-history.rules.js';
import type { TestServerRepository } from './test-server.repository.js';
import { MIGRATOR, RUNTIME, toLoginUrls } from './test-server.rules.js';

/**
 * One superuser session on the disposable server. What test files share there, the two roles and
 * a migrated template for each history, is made once, under one lock; copies need no lock.
 */
export class TestServerClient {
  private readonly session: Client;

  constructor(
    private readonly url: string,
    private readonly catalogue: TestServerRepository,
    private readonly histories: Pick<
      MigrationHistoryClient,
      'read' | 'lendAsFolder'
    >,
    private readonly migrations: Pick<MigrationService, 'applyMigrations'>,
  ) {
    this.session = new Client({ connectionString: url });
    this.session.on('error', () => undefined);
  }

  async connect(): Promise<void> {
    await this.session.connect();
  }

  /** The database `name`, copied from the template of the history through `upTo`. */
  async createCopy(name: string, upTo?: string): Promise<void> {
    const history = this.histories.read(upTo);
    const template = nameTemplate(history);
    await this.catalogue.lock(this.session);
    try {
      await this.createMissingRoles();
      await this.prepareMissingTemplate(template, history);
    } finally {
      await this.catalogue.unlock(this.session);
    }
    await this.catalogue.createDatabase(this.session, name, template);
  }

  /** Brings the database `name` to the history through `upTo`, with the migrator's own login. */
  async applyHistory(name: string, upTo?: string): Promise<void> {
    await this.migrate(name, this.histories.read(upTo));
  }

  async countBlocked(name: string): Promise<number> {
    return await this.catalogue.countBlocked(this.session, name);
  }

  async dropCopy(name: string): Promise<void> {
    await this.catalogue.dropDatabase(this.session, name);
  }

  async close(): Promise<void> {
    await this.session.end();
  }

  private async createMissingRoles(): Promise<void> {
    const present = await this.catalogue.listRoles(this.session);
    for (const role of [MIGRATOR, RUNTIME]) {
      if (!present.includes(role)) {
        await this.catalogue.createRole(this.session, role);
      }
    }
  }

  /** The mark is written last: a template without it is what a killed run left, and is made anew. */
  private async prepareMissingTemplate(
    template: string,
    history: MigrationHistory,
  ): Promise<void> {
    if (await this.catalogue.isFinished(this.session, template)) {
      return;
    }
    await this.catalogue.dropDatabase(this.session, template);
    await this.catalogue.createDatabase(this.session, template, 'template1');
    await this.prepareSchema(template);
    await this.migrate(template, history);
    await this.catalogue.markFinished(this.session, template);
  }

  private async prepareSchema(name: string): Promise<void> {
    const inside = new Client({
      connectionString: toLoginUrls(this.url, name).admin,
    });
    await inside.connect();
    try {
      await this.catalogue.grantSchema(inside);
    } finally {
      await inside.end();
    }
  }

  private async migrate(
    name: string,
    history: MigrationHistory,
  ): Promise<void> {
    const target = {
      connectionString: toLoginUrls(this.url, name).owner,
      expectedDatabase: name,
      expectedRole: MIGRATOR,
    };
    await this.histories.lendAsFolder(history, async (folder) => {
      await this.migrations.applyMigrations(target, folder);
    });
  }
}
