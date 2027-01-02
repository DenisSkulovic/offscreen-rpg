import type { CaseFolderClient } from './case-folder.client.js';
import { isRecording, judgeCase } from './case.rules.js';
import {
  ANSWER_FILE,
  CASES_FOLDER,
  CONTENT_FILE,
  INSTRUCTIONS_FILE,
  LIBRARY,
} from './case.types.js';
import type { CheckedCase, FolderEntry, PlayableCase } from './case.types.js';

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
    const entries = await this.folders.listTree(CASES_FOLDER);
    const cases = entries.filter(({ path }) => !path.includes('/'));
    return await Promise.all(
      cases.map(async ({ path: name, kind }) =>
        kind === 'folder'
          ? await this.checkCase(name, entries, profiles)
          : { kind: 'refused', name, refusals: ['is no folder'] },
      ),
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
  ): Promise<CheckedCase> {
    const folder = `${name}/`;
    const entries = all
      .filter(({ path }) => path.startsWith(folder))
      .map(({ path, kind }) => ({ path: path.slice(folder.length), kind }));
    const files = entries
      .filter(({ kind }) => kind === 'file')
      .map(({ path }) => path);
    const readFile = async (file: string): Promise<string | undefined> =>
      files.includes(file) ? await this.readText(name, file) : undefined;
    const judged = judgeCase({
      entries,
      content: await readFile(CONTENT_FILE),
      answer: await readFile(ANSWER_FILE),
      profiles,
      recordings: await Promise.all(
        files.filter(isRecording).map(async (path) => ({
          path,
          text: await this.readText(name, path),
        })),
      ),
    });
    if (judged.kind === 'refused') {
      return { kind: 'refused', name, refusals: judged.refusals };
    }
    const { content, answer, recordings } = judged;
    const documents = await this.readLibrary(name, files);
    const instructions = await readFile(INSTRUCTIONS_FILE);
    return {
      kind: 'whole',
      case: {
        name,
        content,
        answer,
        documents,
        recordings,
        ...(instructions !== undefined && { instructions }),
      },
    };
  }

  private async readLibrary(
    name: string,
    files: readonly string[],
  ): Promise<PlayableCase['documents']> {
    return await Promise.all(
      files
        .filter((file) => file.startsWith(LIBRARY))
        .map(async (file) => ({
          path: file.slice(LIBRARY.length),
          text: await this.readText(name, file),
        })),
    );
  }

  private async readText(name: string, file: string): Promise<string> {
    return await this.folders.readText(`${CASES_FOLDER}/${name}/${file}`);
  }
}
