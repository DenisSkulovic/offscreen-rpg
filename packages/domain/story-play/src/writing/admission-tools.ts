// The tool definition an admission grants, built before any attempt exists by the writer's own
// tool factories over inert providers, so admission and runtime share one construction.
import type { ExecutionDefinition } from '@offscreen/agents/turn';
import { composeTools, writerTools } from './compose.js';
import type { WriterPurpose } from './policy.js';

/** Fails closed: an admission-time provider that is reached at all is a defect. */
function inert(name: string): never {
  return new Proxy(
    {
      id: name,
      name,
      provider: name,
      status: 'ready',
      // Mastra offers write tools only over a writable mount, as the candidate is.
      readOnly: false,
    },
    {
      get(target, prop) {
        if (prop === 'then') {
          return undefined;
        }
        if (typeof prop === 'string' && prop in target) {
          return target[prop as keyof typeof target];
        }
        return () => {
          throw new Error(`inert admission dependency used: ${name}`);
        };
      },
    },
  ) as never;
}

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
    definition = writerTools({
      purpose,
      db: inert('db'),
      storyId: 'admission',
      setId: 'admission',
      fence: fail,
      readFence: fail,
      context: {
        profileBody: '',
        missionContext: '',
        direction: '',
        atHand: [],
        ...(withSkills && { skillSource: inert('skills') }),
      },
      filesystemFor: () => inert('filesystem'),
      readOnlyMounts: () => ({}),
      grep: fail,
      research: { search: fail, history: fail },
      seal: fail,
      resolveDocument: fail,
    }).then(({ tools }) => composeTools(tools).definition);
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
