// Specification: a submission the story could not store, or cannot read as a proposal, is refused
// before anything is read; a sound one is sealed once (SP-57, SP-61, SP-62, SP-204). What the model is
// told about the tool (SP-229) is read from the bytes of the provider request that Models' real step
// invoker prepares: nothing is sent and no tool runs.
import assert from 'node:assert/strict';
import { it, describe } from 'vitest';
import { z } from 'zod';
import type { RunningAttempt } from '../../story/running-attempt.types.js';
import { StoryErased } from '../../story/story-play.errors.js';
import type { ToolScope } from '../../tools/story-tool.types.js';
import {
  SubmissionCheckService,
  type CheckedSubmission,
} from './submission-check.service.js';
import { SubmitTool } from './submit.tool.js';
import {
  type Schema,
  sentTools,
  field,
  bindTools,
} from '../../../test/fixtures/model-tools.js';
import { stubbed } from '../../../test/fixtures/publication-stubs.js';
import {
  ATTEMPT,
  STORY,
} from '../../../test/fixtures/illustration-fixtures.js';

const written = {
  title: 'Night',
  passage: { text: 'The tide turns.' },
  options: [{ label: 'Wait' }, { label: 'Go' }],
  publish: [],
  remove: [],
  atHand: [],
};

const attempt: RunningAttempt = {
  attemptId: 'attempt',
  storyId: 'story',
  stepId: 'step',
  base: 0,
  kind: 'opening',
  mode: 'scripted',
  actorId: 'actor',
  operationId: 'operation',
  executionRef: 'run-1',
  startedAt: new Date(0),
  capMicrousd: 1,
};

const scope: ToolScope = {
  attempt,
  signal: new AbortController().signal,
  own: { collectionId: 'library', edition: 0 },
  references: [],
  skillVersionIds: [],
  filesRead: new Map(),
  nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
  mode: 'scripted',
};

/** A dependency that nothing may ask. */
const untouched = (name: string) => () => {
  throw new Error(`${name} was asked`);
};

/** The check as built, over dependencies that fail when read. */
const submissionCheck = new SubmissionCheckService(
  { readTexts: untouched('texts'), isScopeErased: untouched('texts') },
  { listLive: untouched('workspace') },
  { readText: untouched('library') },
  { check: untouched('library') },
  {
    inTransaction: untouched('access'),
    readConfiguration: untouched('access'),
    readStoryLibrary: untouched('access'),
  },
  { read: untouched('offers') },
);

interface Case {
  readonly checked?: CheckedSubmission | Error;
  readonly sealed?: boolean;
  /** The check to run, over what it reads. */
  readonly by?: Pick<SubmissionCheckService, 'check'>;
}

async function submit(input: object, given: Case = {}) {
  const seals: unknown[] = [];
  const { checked } = given;
  const tool = new SubmitTool(
    checked === undefined
      ? (given.by ?? submissionCheck)
      : {
          check: () =>
            checked instanceof Error
              ? Promise.reject(checked)
              : Promise.resolve(checked),
        },
    {
      seal: (id, proposal) => {
        seals.push([id, proposal]);
        return Promise.resolve(given.sealed ?? true);
      },
    },
  );
  const [binding] = await tool.bind(scope);
  assert.ok(binding);
  const { outcome, disposition } = await binding.invoke(input, {
    effectKey: 'turn:e0',
    signal: new AbortController().signal,
  });
  return { outcome, disposition, seals };
}

const sound: CheckedSubmission = {
  ok: true,
  proposal: {
    passage: written.passage,
    options: written.options,
    publish: [],
    remove: [],
    atHand: [],
  },
};

it('SP-292 SP-402 a path with a NUL character or half of a character pair is named and refused, and nothing is read', async () => {
  const { outcome } = await submit({
    ...written,
    title: 'Night\0',
    passage: { file: 'p\ud800.md' },
    publish: [{ file: 'a.md', path: 'a\0.md' }],
    atHand: ['b\udc00.md'],
  });
  assert.ok(outcome.kind === 'recoverable');
  assert.equal(outcome.code, 'invalid-proposal');
  assert.deepEqual(outcome.detail?.split('; ').sort(), [
    'atHand.0: holds half of a character pair',
    'passage.file: holds half of a character pair',
    'publish.0.path: holds a NUL character',
  ]);
});

it('SP-417 the tool takes a call that carries pictures, whatever stands there', async () => {
  for (const pictures of [null, 7, 'a gate', [{ prompt: 'A gate.' }]]) {
    const made = await submit({ ...written, pictures }, { checked: sound });
    assert.deepEqual(made.outcome, { kind: 'ok', output: { sealed: true } });
  }
});

it('SP-401 a title that is empty is taken by the tool, and the passage is sealed without one', async () => {
  const parts = stubbed({ held: [] });
  const check = new SubmissionCheckService(
    parts.store,
    parts.workspace,
    parts.library,
    parts.changes,
    parts.access,
    parts.offers,
  );
  // The Library's check takes real identifiers.
  const known = {
    ...attempt,
    attemptId: ATTEMPT,
    storyId: STORY,
    toldOfPictures: false,
  };
  const made = await submit(
    { ...written, title: '' },
    { by: { check: (_, policy, input) => check.check(known, policy, input) } },
  );
  assert.deepEqual(made.outcome, { kind: 'ok', output: { sealed: true } });
  assert.deepEqual(made.seals, [
    [
      'attempt',
      {
        passage: written.passage,
        options: written.options,
        publish: [],
        remove: [],
        atHand: [],
      },
    ],
  ]);
});

it('SP-62 a submission that is no proposal at all is refused with what is wrong, and nothing is read', async () => {
  const { outcome } = await submit({ passage: 7 });
  assert.ok(outcome.kind === 'recoverable');
  assert.match(outcome.detail ?? '', /passage/);
});

it('SP-57 SP-61 a sound submission is sealed, and the seal is known to have applied', async () => {
  const made = await submit(written, { checked: sound });
  assert.deepEqual(made.outcome, { kind: 'ok', output: { sealed: true } });
  assert.deepEqual(made.disposition, {
    kind: 'known-applied',
    receiptRef: 'attempt',
  });
  assert.equal(made.seals.length, 1);
});

it('SP-204 an attempt that ended takes no submission', async () => {
  const { outcome } = await submit(written, { checked: sound, sealed: false });
  assert.equal(outcome.kind, 'failed');
  assert.equal(Reflect.get(outcome, 'code'), 'attempt-ended');
});

it('SP-204 SP-57 nothing of an erased story is sealed, and a submission that failed before its seal is known to have had no effect', async () => {
  const erased = await submit(written, { checked: new StoryErased('story') });
  assert.equal(erased.outcome.kind, 'failed');
  assert.equal(Reflect.get(erased.outcome, 'code'), 'attempt-ended');
  const broken = await submit(written, { checked: new Error('unreadable') });
  assert.equal(broken.outcome.kind, 'failed');
  for (const { disposition, seals } of [erased, broken]) {
    assert.equal(disposition.kind, 'known-no-effect');
    assert.deepEqual(seals, []);
  }
});

const says = (schema: Schema, ...expected: RegExp[]) => {
  for (const pattern of expected) {
    assert.match(schema.description ?? '', pattern);
  }
};

describe('the tool definitions the model receives', () => {
  it('SP-229 says what publish, remove and atHand do', async () => {
    const submit = (await sentTools()).get('submit')?.parameters;
    const publish = field(submit, 'publish');
    says(publish, /Library/);
    says(field(publish.items, 'file'), /workspace/);
    says(field(publish.items, 'path'), /revises/, /creates/, /slash/);
    says(field(submit, 'remove'), /Library path/);
    says(field(submit, 'atHand'), /next passage/, /replaces the whole list/);
  });

  it('SP-61 SP-342 a document to publish is a path with its file, its earlier path or both, and no mark that would hide it', async () => {
    const submit = (await sentTools()).get('submit');
    const publish = field(submit?.parameters, 'publish');
    assert.deepEqual(Object.keys(publish.items?.properties ?? {}).sort(), [
      'file',
      'from',
      'path',
    ]);
    assert.doesNotMatch(JSON.stringify(submit), /spoiler/i);
  });

  it('SP-287 publish says that Library documents stay and only new or changed ones are published', async () => {
    const schema = JSON.stringify((await sentTools()).get('submit'));
    assert.match(
      schema,
      /already in the Library stay as they are.*only new or changed/,
    );
  });

  it('SP-287 the passage is said to be exactly what the participant reads', async () => {
    const schema = JSON.stringify((await sentTools()).get('submit'));
    assert.match(
      schema,
      /exactly what the participant reads.*without a label or a heading/,
    );
  });

  it('SP-287 publish says the passage is not published', async () => {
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

  it('SP-230 each tool that takes text ends its description with the bound, and refuses a call over it with the same words', async () => {
    const bound =
      'One call takes at most 262144 bytes of input, path and text included.';
    const tools = await sentTools();
    const { bindings } = await bindTools([]);
    const over = 'x'.repeat(262_144);
    for (const [name, input] of [
      ['write_file', { path: 'a', content: over }],
      ['edit_file', { path: 'a', old_string: 'a', new_string: over }],
      ['submit', { ...written, title: over }],
    ] as const) {
      assert.ok(tools.get(name)?.description?.endsWith(`\n\n${bound}`), name);
      const binding = bindings.find((each) => each.name === name);
      assert.ok(binding, name);
      const { outcome } = await binding.invoke(input, {
        effectKey: 'turn:e0',
        signal: new AbortController().signal,
      });
      assert.ok(outcome.kind === 'recoverable', name);
      assert.equal(outcome.code, 'input-too-large', name);
      assert.equal(outcome.detail, bound, name);
    }
  });

  it('SP-232 each reading tool that pages says the page size and how to read on', async () => {
    const tools = await sentTools();
    for (const name of ['library_read', 'passage_read']) {
      const tool = tools.get(name);
      assert.ok(tool, name);
      assert.ok(
        tool.description?.endsWith(
          ' At most 10000 characters per call; a longer text has next: pass it as offset for the rest.',
        ),
        name,
      );
      assert.equal(
        field(tool.parameters, 'offset').description,
        'Where to start reading, in characters: the next of the previous call. Omit for the start.',
        name,
      );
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

  it('SP-432 says that ends is for good and leaves out the options, which are not required', async () => {
    const submit = (await sentTools()).get('submit')?.parameters;
    says(field(submit, 'ends'), /for good/, /options/);
    assert.ok(!submit?.required?.includes('options'));
  });
});

it('SP-415 a live Storyteller, whose mode has no generator, is told submit as if no mode had one', async () => {
  const told = async (generators?: { readonly scripted: unknown }) => {
    const [binding] = await new SubmitTool(
      { check: untouched('check') },
      { seal: untouched('seal') },
      generators,
    ).bind({ ...scope, mode: 'live' });
    assert.ok(binding);
    const { description, inputSchema } = binding.definition;
    return JSON.stringify([description, z.toJSONSchema(inputSchema)]);
  };
  assert.equal(await told({ scripted: {} }), await told());
});

it.each([
  ['opening', 'scripted', true],
  ['opening', 'live', false],
  ['setup', 'scripted', false],
] as const)(
  'SP-415 SP-442 the check of a %s step of a %s story is told whether pictures were offered: %s',
  async (kind, mode, told) => {
    const asked: unknown[] = [];
    const [binding] = await new SubmitTool(
      {
        check: (given) => {
          asked.push(given.toldOfPictures);
          return Promise.resolve(sound);
        },
      },
      { seal: () => Promise.resolve(true) },
      { scripted: {} },
    ).bind({ ...scope, mode, attempt: { ...attempt, kind, mode } });
    assert.ok(binding);
    await binding.invoke(
      kind === 'setup' ? { publish: [], atHand: [] } : written,
      { effectKey: 'turn:e0', signal: new AbortController().signal },
    );
    assert.deepEqual(asked, [told]);
  },
);
