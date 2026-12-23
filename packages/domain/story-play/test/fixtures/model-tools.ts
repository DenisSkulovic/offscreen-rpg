import assert from 'node:assert/strict';
import { composeAgent } from '@offscreen/agents/composition';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createModelServices } from '@offscreen/models/execution';
import { createStorytellerServices } from '@offscreen/storyteller';
import { z } from 'zod';
import type { StoryTool } from '../../src/tools/story-tool.types.js';
import { LibraryHistoryTool } from '../../src/library/library-history.tool.js';
import { LibraryListTool } from '../../src/library/library-list.tool.js';
import { LibraryReadTool } from '../../src/library/library-read.tool.js';
import { LibrarySearchTool } from '../../src/library/library-search.tool.js';
import { PassageReadTool } from '../../src/writing/publication/passage-read.tool.js';
import { SubmitTool } from '../../src/writing/publication/submit.tool.js';
import { FileTool } from '../../src/writing/turn/workspace/file.tool.js';

export interface Schema {
  readonly description?: string | undefined;
  readonly properties?: Record<string, Schema> | undefined;
  readonly items?: Schema | undefined;
  readonly anyOf?: readonly Schema[] | undefined;
  readonly minItems?: number | undefined;
  readonly maxItems?: number | undefined;
  readonly maxLength?: number | undefined;
}

export const schema: z.ZodType<Schema> = z.lazy(() =>
  z.object({
    description: z.string().optional(),
    properties: z.record(z.string(), schema).optional(),
    items: schema.optional(),
    anyOf: z.array(schema).optional(),
    minItems: z.number().optional(),
    maxItems: z.number().optional(),
    maxLength: z.number().optional(),
  }),
);

export const sentTool = z.object({
  name: z.string(),
  description: z.string().optional(),
  parameters: schema,
});

export const sentRequest = z.object({
  tools: z.array(z.object({ function: sentTool })),
});

/** A dependency no definition needs: asking it would be a defect. */
export const unasked = () => {
  throw new Error('building a definition asked a dependency');
};

export const reading = {
  listDocuments: unasked,
  searchDocuments: unasked,
  readDocument: unasked,
  readVersions: unasked,
};

/** The Storyteller's tools in the order a turn binds them, with the skills asked for. */
export async function bindTools(
  skillVersionIds: string[],
  filesClass: typeof FileTool = FileTool,
) {
  // Building the definitions reads nothing: any statement would be a defect.
  const scripted = scriptedDatabase();
  const opened: (readonly string[])[] = [];
  const files = new filesClass(
    {
      listLive: unasked,
      find: unasked,
      isDirectory: unasked,
      readText: unasked,
      prepare: unasked,
      commit: unasked,
    },
    {
      openSkills: async (db, ids) => {
        opened.push(ids);
        return await createStorytellerServices().pins.openSkills(db, []);
      },
    },
    scripted.db,
  );
  const tools: StoryTool[] = [
    new LibraryListTool(reading),
    new LibrarySearchTool(reading),
    new LibraryReadTool(reading),
    new LibraryHistoryTool(reading),
    new PassageReadTool({ readPublished: unasked }),
    files,
    new SubmitTool(
      { check: unasked },
      { seal: unasked },
      { listLive: unasked },
    ),
  ];
  const scope = {
    attempt: {
      attemptId: 'attempt',
      storyId: 'story',
      stepId: 'step',
      kind: 'opening',
      mode: 'scripted',
      actorId: 'actor',
      operationId: 'operation',
      executionRef: 'execution',
      startedAt: new Date(0),
      capMicrousd: 0,
    },
    signal: new AbortController().signal,
    own: { collectionId: 'library', edition: 0 },
    references: [],
    skillVersionIds,
    nextPolicy: { steps: 8, toolCalls: 40, tokens: 20_000 },
  } as const;
  const bindings = [];
  for (const tool of tools) {
    bindings.push(...(await tool.bind({ ...scope, references: [] })));
  }
  return { bindings, opened, scripted };
}

/** The tool definitions inside the prepared request, as the provider receives them. */
export async function sentTools({ withSkills = false } = {}): Promise<
  Map<string, z.infer<typeof sentTool>>
> {
  const { bindings, scripted } = await bindTools(withSkills ? ['skill-1'] : []);
  assert.equal(scripted.statements.length, 0);
  const composed = composeAgent({
    tools: bindings.map((binding) => ({ binding, version: '1' })),
    terminal: { tool: 'submit' },
    limits: { maxSteps: 2, maxToolCalls: 2 },
  });
  assert.ok(composed.ok);
  const { steps: invoker } = createModelServices({
    transport: {
      kind: 'scripted',
      baseURL: 'https://scripted.invalid/api/v1',
      endpointPath: '/chat/completions',
      maxRequestBytes: 4 * 1024 * 1024,
      maxResponseBytes: 1024 * 1024,
      effectIdHeaders: ['x-generation-id'],
      script: () => new Response('unused', { status: 500 }),
      generation: () => new Response('unused', { status: 500 }),
    },
    model: 'openai/gpt-4o-mini',
    routing: {
      only: ['openai'],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
    },
    caps: {
      events: 8192,
      textUnits: 65536,
      metadataBytes: 512 * 1024,
      rawBytes: 2 * 1024 * 1024,
    },
  });
  const { bytes } = await invoker.prepareWire({
    instructions: 'instructions',
    messages: [{ role: 'user', content: 'message' }],
    toolChoice: 'auto',
    tools: composed.bindings.toolsFor(composed.bindings.names),
    maxOutputTokens: 512,
    abortSignal: new AbortController().signal,
  });
  const wire = sentRequest.parse(
    JSON.parse(Buffer.from(bytes).toString('utf8')),
  );
  return new Map(wire.tools.map((t) => [t.function.name, t.function]));
}

export function field(schema: Schema | undefined, name: string): Schema {
  const found = schema?.properties?.[name];
  assert.ok(found, `the request offers no field ${name}`);
  return found;
}
