// The tool definition an admission grants, built before any attempt exists by the writer's own
// tool factories over inert providers, so admission and runtime share one construction.
import type { ExecutionDefinition } from '@offscreen/agents/turn';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { skillSourceFor } from '@offscreen/storyteller';
import { workingFilesystem } from '../workspace/filesystem.js';
import { composeTools, writerTools } from './compose.js';
import type { WriterPurpose } from './policy.js';

/**
 * A real Drizzle client over a pool that is never connected: admission runs no statement, and
 * one reached would fail to connect rather than touch a database.
 */
const admissionDb = createDatabase(
  readDatabaseConfig({
    DATABASE_URL: 'postgres://admission@localhost:5432/admission',
  }),
  () => undefined,
).db;

const admissionDefinitions = new Map<string, Promise<ExecutionDefinition>>();

/**
 * The tool definition an admission of `purpose` would run, built by the writer's own factories
 * over inert providers: no database, story resource or provider is reachable.
 */
export function writerToolDefinition(
  purpose: WriterPurpose,
  withSkills: boolean,
): Promise<ExecutionDefinition> {
  const key = `${purpose}|${String(withSkills)}`;
  let definition = admissionDefinitions.get(key);
  if (definition === undefined) {
    const fail = (): never => {
      throw new Error('inert admission dependency used');
    };
    const skillSource = withSkills
      ? skillSourceFor(admissionDb, [])
      : Promise.resolve(undefined);
    definition = skillSource
      .then((source) =>
        writerTools({
          purpose,
          db: admissionDb,
          storyId: 'admission',
          setId: 'admission',
          fence: fail,
          readFence: fail,
          context: {
            profileBody: '',
            missionContext: '',
            direction: '',
            atHand: [],
            ...(source !== undefined && { skillSource: source }),
          },
          filesystemFor: (area, invocation) =>
            workingFilesystem({
              db: admissionDb,
              storyId: 'admission',
              setId: 'admission',
              area,
              fence: fail,
              readFence: fail,
              invocation,
            }),
          readOnlyMounts: () => ({}),
          grep: fail,
          research: { search: fail, history: fail },
          seal: fail,
          resolveDocument: fail,
        }),
      )
      .then(({ tools }) => composeTools(tools).definition);
    admissionDefinitions.set(key, definition);
    // A failed construction is not cached: the next admission builds again.
    const built = definition;
    built.catch(() => {
      if (admissionDefinitions.get(key) === built) {
        admissionDefinitions.delete(key);
      }
    });
  }
  return definition;
}
