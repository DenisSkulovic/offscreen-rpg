import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cutJournal } from './migration-history.rules.js';
import type { MigrationHistory } from './migration-history.rules.js';

const JOURNAL = 'meta/_journal.json';

/** The files of the application history, whole or through one migration. */
export class MigrationHistoryClient {
  constructor(private readonly folder: string) {}

  read(upTo?: string): MigrationHistory {
    const journal = cutJournal(this.readText(JOURNAL), upTo);
    return {
      [JOURNAL]: journal.text,
      ...Object.fromEntries(
        journal.tags.map((tag) => [`${tag}.sql`, this.readText(`${tag}.sql`)]),
      ),
    };
  }

  /** The history as the folder the migrator reads, for as long as `work` takes. */
  async lendAsFolder(
    history: MigrationHistory,
    work: (folder: string) => Promise<void>,
  ): Promise<void> {
    const folder = mkdtempSync(join(tmpdir(), 'test-history-'));
    try {
      mkdirSync(join(folder, 'meta'));
      for (const [name, text] of Object.entries(history)) {
        writeFileSync(join(folder, name), text);
      }
      await work(folder);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  private readText(name: string): string {
    return readFileSync(join(this.folder, name), 'utf8');
  }
}
