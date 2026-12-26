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

const JOURNAL = 'meta/_journal.json';
/** The file that marks the root of a repository. */
const WORKSPACE = 'pnpm-workspace.yaml';

/** The files of one history of migrations, whole or through one migration. */
export class MigrationHistoryClient {
  private readonly folder: string;

  /** `named` is absolute, or starts at the repository of the working directory. */
  constructor(named: string) {
    // The repository of the caller, so that one checkout never reads another's history.
    this.folder = isAbsolute(named)
      ? named
      : join(this.findRepository(), named);
    if (!existsSync(join(this.folder, JOURNAL))) {
      throw new Error(
        `DB_TEST_MIGRATIONS names no history: ${this.folder} has no ${JOURNAL}`,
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
    let folder = process.cwd();
    while (!existsSync(join(folder, WORKSPACE))) {
      if (folder === dirname(folder)) {
        throw new Error(
          `DB_TEST_MIGRATIONS is relative to the repository, and no folder at or above the working directory holds ${WORKSPACE}`,
        );
      }
      folder = dirname(folder);
    }
    return folder;
  }

  private readText(name: string): string {
    return readFileSync(join(this.folder, name), 'utf8');
  }
}
