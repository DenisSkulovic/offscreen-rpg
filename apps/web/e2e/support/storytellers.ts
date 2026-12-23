// Publishes the checked-in built-in storytellers (`content/storyteller`), as
// `storyteller/test/fixtures/builtin-content.ts` loads them. No deployment step publishes them yet.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadFrom, openDatabase, REPO_ROOT } from './workspace';

const OWNER = 'packages/domain/storyteller';

export async function publishBuiltinStorytellers(url: string): Promise<void> {
  const api = loadFrom<{
    builtinManifestSchema: {
      parse(value: unknown): {
        profileFile: string;
        skills: { name: string }[];
      };
    };
    createSkillPreparationServices(): {
      skillPreparation: {
        prepare(
          source: unknown,
          name: string,
        ): Promise<{ status: string; skill?: unknown }>;
      };
    };
    createStorytellerPublishingServices(db: unknown): {
      publication: {
        publish(
          context: { operator: string; sourceRef: string | null },
          prepared: unknown,
        ): Promise<{ status: string }>;
      };
    };
  }>(OWNER, './dist/src/index.js', [
    'builtinManifestSchema',
    'createSkillPreparationServices',
    'createStorytellerPublishingServices',
  ]);
  // The skill source is resolved from the owning package's installed tree.
  const { LocalSkillSource } = loadFrom<{
    LocalSkillSource: new (options: { basePath: string }) => unknown;
  }>(OWNER, '@mastra/core/workspace', ['LocalSkillSource']);

  const content = join(REPO_ROOT, 'content/storyteller');
  const source = new LocalSkillSource({ basePath: join(content, 'skills') });
  const database = openDatabase(url);
  const { skillPreparation } = api.createSkillPreparationServices();
  const { publication } = api.createStorytellerPublishingServices(database.db);
  try {
    for (const key of await readdir(join(content, 'profiles'))) {
      const dir = join(content, 'profiles', key);
      const manifest = api.builtinManifestSchema.parse(
        JSON.parse(await readFile(join(dir, 'profile.json'), 'utf8')),
      );
      const body = await readFile(join(dir, manifest.profileFile), 'utf8');
      const skills = [];
      for (const entry of manifest.skills) {
        const prepared = await skillPreparation.prepare(source, entry.name);
        if (prepared.status !== 'prepared') {
          throw new Error(`skill ${entry.name}: ${prepared.status}`);
        }
        skills.push(prepared.skill);
      }
      const result = await publication.publish(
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
