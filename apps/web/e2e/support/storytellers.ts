// Publishes the checked-in built-in storytellers (`content/storyteller`), as
// `storyteller/test/fixtures/builtin-content.ts` loads them. No deployment step publishes them yet.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadFrom, openDatabase, REPO_ROOT } from './workspace';

const OWNER = 'packages/domain/storyteller';
const SKILLS_OWNER = 'packages/ai/agents';

export async function publishBuiltinStorytellers(url: string): Promise<void> {
  const api = await loadFrom<{
    builtinManifestSchema: {
      parse(value: unknown): {
        profileFile: string;
        skills: { name: string }[];
      };
    };
    createStorytellerServices(): {
      builtins: {
        publish(
          db: unknown,
          context: { operator: string; sourceRef: string | null },
          prepared: unknown,
        ): Promise<{ status: string }>;
      };
    };
  }>(OWNER, './dist/src/index.js', [
    'builtinManifestSchema',
    'createStorytellerServices',
  ]);
  // Skills are Agents': its services and Mastra are resolved from its installed tree.
  const { createSkillService } = await loadFrom<{
    createSkillService: () => {
      prepare(
        source: unknown,
        name: string,
      ): Promise<{ status: string; skill?: unknown }>;
    };
  }>(SKILLS_OWNER, './dist/src/public/skills.index.js', ['createSkillService']);
  const { LocalSkillSource } = await loadFrom<{
    LocalSkillSource: new (options: { basePath: string }) => unknown;
  }>(SKILLS_OWNER, '@mastra/core/workspace', ['LocalSkillSource']);

  const content = join(REPO_ROOT, 'content/storyteller');
  const source = new LocalSkillSource({ basePath: join(content, 'skills') });
  const database = await openDatabase(url);
  const preparation = createSkillService();
  const { builtins } = api.createStorytellerServices();
  try {
    for (const key of await readdir(join(content, 'profiles'))) {
      const dir = join(content, 'profiles', key);
      const manifest = api.builtinManifestSchema.parse(
        JSON.parse(await readFile(join(dir, 'profile.json'), 'utf8')),
      );
      const body = await readFile(join(dir, manifest.profileFile), 'utf8');
      const skills = [];
      for (const entry of manifest.skills) {
        const prepared = await preparation.prepare(source, entry.name);
        if (prepared.status !== 'prepared') {
          throw new Error(`skill ${entry.name}: ${prepared.status}`);
        }
        skills.push(prepared.skill);
      }
      const result = await builtins.publish(
        database.db,
        { operator: 'e2e', sourceRef: null },
        { manifest, body, skills },
      );
      if (result.status !== 'published') {
        throw new Error(`builtin ${key}: ${result.status}`);
      }
    }
  } finally {
    await database.close();
  }
}
