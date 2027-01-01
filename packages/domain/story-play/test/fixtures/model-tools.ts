import assert from 'node:assert/strict';
import { composeAgent } from '@offscreen/agents/composition';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createLibraryTools } from '@offscreen/library/agent-tools';
import { createModelServices } from '@offscreen/models/execution';
import { createSkillService } from '@offscreen/agents/skills';
import { z } from 'zod';
import type { StepKind } from '../../src/story/story-play.types.js';
import type { StoryTool } from '../../src/tools/story-tool.types.js';
import { PassageReadTool } from '../../src/writing/publication/passage-read.tool.js';
import { PassageSearchTool } from '../../src/writing/publication/passage-search.tool.js';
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
  readonly type?: string | undefined;
  readonly enum?: readonly string[] | undefined;
  readonly const?: string | undefined;
  readonly pattern?: string | undefined;
  readonly required?: readonly string[] | undefined;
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
    type: z.string().optional(),
    enum: z.array(z.string()).optional(),
    const: z.string().optional(),
    pattern: z.string().optional(),
    required: z.array(z.string()).optional(),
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

/** The Storyteller's tools in the order a turn binds them, with the skills asked for. */
export async function bindTools(
  skillVersionIds: string[],
  filesClass: typeof FileTool = FileTool,
  kind: StepKind = 'opening',
  drawn = false,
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
        return await createSkillService().openSkills(db, []);
      },
    },
    scripted.db,
  );
  const tools: StoryTool[] = [
    ...createLibraryTools(
      { listDocumentsByPathAt: unasked },
      { searchDocumentsAt: unasked },
      {
        findDocument: unasked,
        readVersion: unasked,
        readBegunVersion: unasked,
        listVersions: unasked,
      },
      { inSnapshot: unasked },
    ),
    new PassageReadTool({ readPublished: unasked }),
    new PassageSearchTool({ searchPublished: unasked }),
    files,
    new SubmitTool(
      { check: unasked },
      { seal: unasked },
      drawn ? { scripted: {} } : undefined,
    ),
  ];
  const scope = {
    attempt: {
      attemptId: 'attempt',
      storyId: 'story',
      stepId: 'step',
      base: 0,
      kind,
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
    filesRead: new Map(),
    nextPolicy: { steps: 8, toolCalls: 40, tokens: 20_000 },
    mode: 'scripted',
  } as const;
  const bindings = [];
  for (const tool of tools) {
    bindings.push(...(await tool.bind({ ...scope, references: [] })));
  }
  return { bindings, opened, scripted };
}

/** The tool definitions inside the prepared request, as the provider receives them. */
export async function sentTools({
  withSkills = false,
  kind = 'opening',
  drawn = false,
}: { withSkills?: boolean; kind?: StepKind; drawn?: boolean } = {}): Promise<
  Map<string, z.infer<typeof sentTool>>
> {
  const { bindings, scripted } = await bindTools(
    withSkills ? ['skill-1'] : [],
    FileTool,
    kind,
    drawn,
  );
  assert.equal(scripted.statements.length, 0);
  const composed = composeAgent({
    tools: bindings.map((binding) => ({ binding, version: '1' })),
    terminal: { tool: 'submit' },
  });
  assert.ok(composed.ok);
  const { steps: invoker } = createModelServices({
    settings: {
      supplier: 'scripted',
      providerId: 'openai',
      modelId: 'openai/gpt-4o-mini',
      endpoint: 'https://scripted.invalid/api/v1/chat/completions',
      unitPrices: {
        inputMicrousdPerMillionTokens: '1',
        outputMicrousdPerMillionTokens: '1',
      },
      maxOutputTokensPerStep: 512,
    },
    transport: {
      kind: 'scripted',
      script: () => new Response('unused', { status: 500 }),
      generation: () => new Response('unused', { status: 500 }),
    },
  });
  const { bytes } = await invoker.prepareWire({
    instructions: 'instructions',
    messages: [{ role: 'user', content: 'message' }],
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
