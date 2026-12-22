// Specification: what the model is told about its tools (SP-229), read from the bytes of the
// provider request that Models' real step invoker prepares. Nothing is sent and no tool runs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { composeAgent } from '@offscreen/agents/composition';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  createStepInvoker,
  createTransport,
  type StepRequest,
} from '@offscreen/models/execution';
import { skillSourceFor } from '@offscreen/storyteller';
import { z } from 'zod';
import { submitBinding } from '../../../src/attempt/submit.js';
import { workspaceBindings } from '../../../src/workspace/bindings.js';

interface Schema {
  readonly description?: string | undefined;
  readonly properties?: Record<string, Schema> | undefined;
  readonly items?: Schema | undefined;
  readonly anyOf?: readonly Schema[] | undefined;
  readonly minItems?: number | undefined;
  readonly maxItems?: number | undefined;
  readonly maxLength?: number | undefined;
}

const schema: z.ZodType<Schema> = z.lazy(() =>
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

const sentTool = z.object({
  name: z.string(),
  description: z.string().optional(),
  parameters: schema,
});

const sentRequest = z.object({
  tools: z.array(z.object({ function: sentTool })),
});

/** The tool definitions inside the prepared request, as the provider receives them. */
async function sentTools({ withSkills = false } = {}): Promise<
  Map<string, z.infer<typeof sentTool>>
> {
  // Building the definitions reads nothing: any statement would be a defect.
  const scripted = scriptedDatabase(
    () => new Error('a tool definition read the database'),
  );
  const bindings = [
    ...(await workspaceBindings({
      db: scripted.db,
      storyId: 'story',
      stepId: 'step',
      attemptId: 'attempt',
      libraries: {
        own: { collectionId: 'library', edition: 0 },
        references: [],
      },
      ...(withSkills && { skillSource: await skillSourceFor(scripted.db, []) }),
    })),
    submitBinding(
      scripted.db,
      {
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
      { steps: 8, toolCalls: 40, tokens: 20_000 },
    ),
  ];
  assert.equal(scripted.statements.length, 0);
  await scripted.close();
  const composed = composeAgent({
    tools: bindings.map((binding) => ({ binding, version: '1' })),
    terminal: { tool: 'submit' },
    limits: { maxSteps: 2, maxToolCalls: 2 },
  });
  assert.ok(composed.ok);
  const invoker = createStepInvoker({
    transport: await createTransport({
      kind: 'scripted',
      baseURL: 'https://scripted.invalid/api/v1',
      endpointPath: '/chat/completions',
      maxRequestBytes: 4 * 1024 * 1024,
      maxResponseBytes: 1024 * 1024,
      effectIdHeaders: ['x-generation-id'],
      script: () => new Response('unused', { status: 500 }),
      generation: () => new Response('unused', { status: 500 }),
    }),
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
  } as StepRequest);
  const wire = sentRequest.parse(
    JSON.parse(Buffer.from(bytes).toString('utf8')),
  );
  return new Map(wire.tools.map((t) => [t.function.name, t.function]));
}

/** The paths of the fields that carry no description. */
function undescribed(schema: Schema, at: string): string[] {
  return [
    ...Object.entries(schema.properties ?? {}).flatMap(([name, field]) => [
      ...((field.description ?? '') === '' ? [`${at}.${name}`] : []),
      ...undescribed(field, `${at}.${name}`),
    ]),
    ...(schema.items === undefined ? [] : undescribed(schema.items, at)),
    ...(schema.anyOf ?? []).flatMap((branch) => undescribed(branch, at)),
  ];
}

function field(schema: Schema | undefined, name: string): Schema {
  const found = schema?.properties?.[name];
  assert.ok(found, `the request offers no field ${name}`);
  return found;
}

const says = (schema: Schema, ...expected: RegExp[]) => {
  for (const pattern of expected) {
    assert.match(schema.description ?? '', pattern);
  }
};

describe('the tool definitions the model receives', () => {
  it('SP-229 describes every field of every tool', async () => {
    const tools = await sentTools();
    assert.ok(tools.has('submit') && tools.has('library_read'));
    assert.deepEqual(
      [...tools.values()].flatMap((t) => [
        ...((t.description ?? '') === '' ? [t.name] : []),
        ...undescribed(t.parameters, t.name),
      ]),
      [],
    );
  });

  it('SP-54 offers the skill tools only to a profile with skills', async () => {
    const plain = await sentTools();
    const skilled = await sentTools({ withSkills: true });
    const added = [...skilled.keys()].filter((name) => !plain.has(name));
    assert.ok(added.includes('skill') && added.includes('skill_read'));
    assert.ok(added.every((name) => name.startsWith('skill')));
  });

  it('SP-229 says what publish, spoiler, remove and atHand do', async () => {
    const submit = (await sentTools()).get('submit')?.parameters;
    const publish = field(submit, 'publish');
    says(publish, /Library/);
    says(field(publish.items, 'file'), /workspace/);
    says(field(publish.items, 'path'), /revises/, /creates/, /slash/);
    says(field(publish.items, 'spoiler'), /ordinary/, /spoiler-sensitive/);
    says(field(submit, 'remove'), /Library path/);
    says(field(submit, 'atHand'), /next passage/, /replaces the whole list/);
  });

  it('SP-229 publish says that Library documents stay and only new or changed ones are published', async () => {
    const schema = JSON.stringify((await sentTools()).get('submit'));
    assert.match(
      schema,
      /already in the Library stay as they are.*only new or changed/,
    );
  });

  it('SP-229 the passage is said to be exactly what the participant reads', async () => {
    const schema = JSON.stringify((await sentTools()).get('submit'));
    assert.match(
      schema,
      /exactly what the participant reads.*without a label or a heading/,
    );
  });

  it('SP-229 publish says the passage is not published', async () => {
    const schema = JSON.stringify((await sentTools()).get('submit'));
    assert.match(schema, /passage is kept by itself and is not published/);
  });

  it('SP-231 submit states what the passage and the documents at hand may take together', async () => {
    const schema = JSON.stringify((await sentTools()).get('submit'));
    assert.equal(schema.match(/98304/g)?.length, 2);
  });

  it('SP-230 states the input bound of each tool that takes text', async () => {
    const tools = await sentTools();
    for (const name of ['write_file', 'edit_file', 'submit']) {
      assert.match(tools.get(name)?.description ?? '', /\b262144\b/, name);
    }
  });

  it('SP-229 states each bound a proposal is held to, without constraining the call', async () => {
    const submit = (await sentTools()).get('submit')?.parameters;
    const options = field(submit, 'options');
    const publish = field(submit, 'publish');
    const atHand = field(submit, 'atHand');
    const title = field(submit, 'title');
    says(field(submit, 'passage'), /\b100000\b/);
    says(title, /\b200\b/);
    says(options, /\b2\b/, /\b5\b/);
    says(field(options.items, 'label'), /\b120\b/);
    says(field(options.items, 'risk'), /\b500\b/);
    says(field(publish.items, 'file'), /\b512\b/);
    const path = field(publish.items, 'path');
    says(path, /\b320\b/, /\b1024\b/, /\b16\b/, /\b200\b/);
    assert.equal(path.maxLength, undefined);
    says(atHand, /\b20\b/);
    // SP-62: a count beyond its bound must still reach the check, as a correctable refusal.
    assert.deepEqual(
      [options.minItems, options.maxItems, atHand.maxItems, title.maxLength],
      [undefined, undefined, undefined, undefined],
    );
  });
});
