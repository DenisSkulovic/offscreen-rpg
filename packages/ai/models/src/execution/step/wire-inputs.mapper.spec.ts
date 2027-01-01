// What the prepared bytes of a request hold, read from requests that the real library serialized.
import { createHash } from 'node:crypto';
import { Output, tool } from 'ai';
import type { ToolSet } from 'ai';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { SETTINGS } from '../../../test/fixtures/settings.js';
import { finalRequest, stepRequest } from '../../../test/fixtures/step.js';
import { createModelServices } from '../models.module.js';
import type { ModelServicesConfig } from '../models.module.js';
import { toWireInputs } from './wire-inputs.mapper.js';
import type { StepRequest } from './step.types.js';

const ROUTING = {
  only: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
  max_price: { prompt: 3, completion: 15, request: 0 },
};
const SENT_SETTINGS = {
  max_tokens: 512,
  provider: ROUTING,
  usage: { include: true },
  stream: true,
  stream_options: { include_usage: true },
};
const wireBody = z.looseObject({
  tools: z.array(z.unknown()).optional(),
  response_format: z.unknown().optional(),
});

const MODELS: readonly ({ kind: string } & ModelServicesConfig)[] = [
  {
    kind: 'live',
    settings: SETTINGS,
    transport: { kind: 'live', apiKey: 'dummy-key' },
  },
  {
    kind: 'scripted',
    settings: { ...SETTINGS, supplier: 'scripted' },
    transport: { kind: 'scripted', script: () => new Response() },
  },
];

function digestOf(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function makeTools(readDescription = 'Read one record.'): ToolSet {
  return {
    write_note: tool({
      description: 'Write one note.',
      inputSchema: z.strictObject({ text: z.string() }),
    }),
    read_record: tool({
      description: readDescription,
      inputSchema: z.strictObject({ id: z.string() }),
    }),
  };
}

async function prepare(config: ModelServicesConfig, request: StepRequest) {
  const wire = await createModelServices(config).steps.prepareWire(request);
  const text = Buffer.from(wire.bytes).toString('utf8');
  return { text, body: wireBody.parse(JSON.parse(text)), wire };
}

test.each(MODELS)(
  'MOD-189 each tool is named with the digest of what is sent of it, in the order sent, $kind',
  async (config) => {
    const { text, body, wire } = await prepare(
      config,
      stepRequest({ tools: makeTools() }),
    );
    const [first, second] = body.tools ?? [];

    expect(text).toContain(
      `"tools":[${JSON.stringify(first)},${JSON.stringify(second)}]`,
    );
    expect(wire.inputs.tools).toStrictEqual([
      { name: 'write_note', digest: digestOf(first) },
      { name: 'read_record', digest: digestOf(second) },
    ]);
  },
);

test.each(MODELS)(
  'MOD-189 one changed tool description changes the digest of that tool alone, $kind',
  async (config) => {
    const before = await prepare(config, stepRequest({ tools: makeTools() }));
    const after = await prepare(
      config,
      stepRequest({ tools: makeTools('Read one whole record.') }),
    );
    const [note, record] = before.wire.inputs.tools;

    expect(after.wire.inputs).toStrictEqual({
      ...before.wire.inputs,
      tools: [note, after.wire.inputs.tools[1]],
    });
    expect(after.wire.inputs.tools[1]?.name).toBe(record?.name);
    expect(after.wire.inputs.tools[1]?.digest).not.toBe(record?.digest);
  },
);

test.each(MODELS)(
  'MOD-189 MOD-193 another instruction and message change nothing that is returned, $kind',
  async (config) => {
    const before = await prepare(config, stepRequest());
    const after = await prepare(
      config,
      stepRequest({
        instructions: 'Be long.',
        messages: [{ role: 'user', content: 'good bye' }],
      }),
    );

    expect(after.wire.sha256).not.toBe(before.wire.sha256);
    expect(before.wire.inputs.tools).toHaveLength(2);
    expect(after.wire.inputs).toStrictEqual(before.wire.inputs);
  },
);

test.each(MODELS)(
  'MOD-190 MOD-191 the model and each setting sent are returned as values, $kind',
  async (config) => {
    const { wire } = await prepare(config, stepRequest());

    expect(wire.inputs.model).toBe('openai/gpt-4o-mini');
    expect(wire.inputs.settings).toStrictEqual({
      ...SENT_SETTINGS,
      tool_choice: 'auto',
    });
  },
);

test.each(MODELS)(
  'MOD-191 MOD-211 MOD-212 reasoning that is switched off adds its effort none to the bytes and to the settings returned, and nothing else, $kind',
  async (config) => {
    const silent = await prepare(config, stepRequest());
    const off = await prepare(
      { ...config, settings: { ...config.settings, reasoning: 'off' } },
      stepRequest(),
    );
    const sent = '"reasoning":{"effort":"none"},';

    expect(silent.text).not.toContain('reasoning');
    expect(off.text).toContain(sent);
    expect(off.text.replace(sent, '')).toBe(silent.text);
    expect(off.wire.inputs).toStrictEqual({
      ...silent.wire.inputs,
      settings: {
        ...silent.wire.inputs.settings,
        reasoning: { effort: 'none' },
      },
    });
  },
);

test.each(MODELS)(
  'MOD-189 MOD-191 a step without tools names no tool and no tool choice, $kind',
  async (config) => {
    const { wire } = await prepare(config, finalRequest());

    expect(wire.inputs.tools).toStrictEqual([]);
    expect(wire.inputs.settings).toStrictEqual(SENT_SETTINGS);
  },
);

test.each(MODELS)(
  'MOD-192 an output specification is returned as the digest of what is sent of it, $kind',
  async (config) => {
    const schema = z.strictObject({ title: z.string() });
    const { text, body, wire } = await prepare(
      config,
      stepRequest({ output: Output.object({ schema }) }),
    );

    expect(text).toContain(
      `"response_format":${JSON.stringify(body.response_format)}`,
    );
    expect(wire.inputs.output).toBe(digestOf(body.response_format));
  },
);

test.each(MODELS)(
  'MOD-192 a request without an output specification returns no digest of one, $kind',
  async (config) => {
    const { wire } = await prepare(config, stepRequest());

    expect(Object.keys(wire.inputs).sort()).toStrictEqual([
      'model',
      'settings',
      'tools',
    ]);
  },
);

test.each(MODELS)(
  'MOD-191 every member that the library sends is the model, a message, a tool, an output specification or a returned setting, $kind',
  async (config) => {
    const schema = z.strictObject({ title: z.string() });
    const { body, wire } = await prepare(
      config,
      stepRequest({ output: Output.object({ schema }) }),
    );

    expect(Object.keys(body).sort()).toStrictEqual(
      [
        ...Object.keys(wire.inputs.settings),
        'messages',
        'model',
        'response_format',
        'tools',
      ].sort(),
    );
  },
);

test('MOD-193 a member of the bytes that is no named setting is returned nowhere', () => {
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      model: 'some/model',
      max_tokens: 5,
      messages: [{ role: 'user', content: 'a private word' }],
      prediction: { content: 'another private word' },
    }),
  );

  expect(toWireInputs(bytes)).toStrictEqual({
    model: 'some/model',
    tools: [],
    settings: { max_tokens: 5 },
  });
});

test('MOD-10 MOD-189 a tool that the supplier itself would run is refused', () => {
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      model: 'some/model',
      messages: [],
      tools: [{ type: 'openrouter:web_search' }],
    }),
  );

  expect(() => toWireInputs(bytes)).toThrow(z.ZodError);
});
