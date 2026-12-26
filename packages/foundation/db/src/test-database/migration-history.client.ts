import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { cutJournal } from './migration-history.rules.js';
import type { MigrationHistory } from './migration-history.rules.js';
import { START } from './test-server.rules.js';

const JOURNAL = 'meta/_journal.json';
/** The file that marks the root of a repository. */
const WORKSPACE = 'pnpm-workspace.yaml';

/** The files of one history of migrations, whole or through one migration. */
export class MigrationHistoryClient {
  private readonly folder: string;

  /** `named` is absolute, or starts at the repository that holds this package. */
  constructor(named: string) {
    this.folder = isAbsolute(named)
      ? named
      : join(this.findRepository(), named);
    if (!existsSync(join(this.folder, JOURNAL))) {
      throw new Error(
        `DB_TEST_MIGRATIONS names no history: ${this.folder} has no ${JOURNAL}. ${START}`,
      );
    }
  }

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

  private findRepository(): string {
    // From this file, which is the same checkout from src/ and dist/, wherever the run starts.
    let folder = import.meta.dirname;
    while (!existsSync(join(folder, WORKSPACE)) && folder !== dirname(folder)) {
      folder = dirname(folder);
    }
    return folder;
  }

  private readText(name: string): string {
    return readFileSync(join(this.folder, name), 'utf8');
  }
}
