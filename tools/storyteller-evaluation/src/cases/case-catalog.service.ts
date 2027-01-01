import type { CaseFolderClient } from './case-folder.client.js';
import { listRefusals } from './case.rules.js';
import { ANSWER_FILE, CONTENT_FILE } from './case.types.js';
import type { FolderEntry } from './case.types.js';

export interface CheckedCase {
  readonly name: string;
  /** What is wrong with it; none when it is whole. */
  readonly refusals: readonly string[];
}

const CASES = 'storyteller-evaluation/cases';
const PROFILES = 'storyteller/profiles';
const MANIFEST = '/profile.json';

/** Reads the evaluation cases and says of each whether it is whole (EVL-1). */
export class CaseCatalogService {
  constructor(
    private readonly folders: Pick<CaseFolderClient, 'listTree' | 'readText'>,
  ) {}

  /** Every case in the order of the names. */
  async checkCases(): Promise<CheckedCase[]> {
    const profiles = await this.listProfiles();
    const entries = await this.folders.listTree(CASES);
    const cases = entries.filter(({ path }) => !path.includes('/'));
    return await Promise.all(
      cases.map(async ({ path: name, kind }) => ({
        name,
        refusals:
          kind === 'folder'
            ? await this.checkCase(name, entries, profiles)
            : ['is no folder'],
      })),
    );
  }

  private async listProfiles(): Promise<string[]> {
    const entries = await this.folders.listTree(PROFILES);
    return entries
      .filter(({ path }) => path.endsWith(MANIFEST))
      .map(({ path }) => path.slice(0, -MANIFEST.length));
  }

  private async checkCase(
    name: string,
    all: readonly FolderEntry[],
    profiles: readonly string[],
  ): Promise<string[]> {
    const folder = `${name}/`;
    const entries = all
      .filter(({ path }) => path.startsWith(folder))
      .map(({ path, kind }) => ({ path: path.slice(folder.length), kind }));
    const readFile = async (file: string): Promise<string | undefined> =>
      entries.some(({ path, kind }) => path === file && kind === 'file')
        ? await this.folders.readText(`${CASES}/${folder}${file}`)
        : undefined;
    return listRefusals({
      entries,
      content: await readFile(CONTENT_FILE),
      answer: await readFile(ANSWER_FILE),
      profiles,
    });
  }
}
