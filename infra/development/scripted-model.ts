// The provider-free sender (local development and e2e) of `MODELS_SCRIPT_MODULE`: the writer of
// scripted stories (DEV-16, DEV-17, DEV-47, DEV-48, DEV-67), framed as the provider's completion stream, with the supplier's
// generation id and cost. It never reads the prompts: an attempt writes to the workspace, then
// calls `submit` with lorem ipsum. A request without tools asks for a picture's description and gets
// a line of it (DEV-67); one that offers tools but not `submit` is refused. Every call is recorded.
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { z } from 'zod';

/** What the writer reads of a completion request. */
const Request = z.object({
  messages: z
    .array(
      z.object({
        role: z.string(),
        content: z.unknown(),
        tool_calls: z
          .array(z.object({ function: z.object({ arguments: z.string() }) }))
          .optional(),
      }),
    )
    .default([]),
  tools: z
    .array(z.object({ function: z.object({ name: z.string() }) }))
    .default([]),
});
type Messages = z.infer<typeof Request>['messages'];

// Without a call log the count starts at this process's start time, so a restarted Worker writes anew.
let calls = Math.floor(Date.now() / 1000);

/** The two documents a setup or an opening writes; a continuation revises the first, which stays at hand. */
const AT_HAND = 'lorem-notes.md';
const DOCUMENTS = [AT_HAND, 'ipsum-places.md'];

/** A setup names its second document by the call, so another setup writes another one. */
const setupDocuments = (call: number) => [
  AT_HAND,
  `ipsum-places-${String(call)}.md`,
];

const Written = z.object({ path: z.string() });

/** The files that the writer's own earlier reply wrote. */
const writtenPaths = (messages: Messages) =>
  messages
    .flatMap((message) => message.tool_calls ?? [])
    .map(
      ({ function: { arguments: input } }) =>
        Written.parse(JSON.parse(input)).path,
    );

const SENTENCES = [
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit.',
  'Sed do eiusmod *tempor incididunt* ut labore et dolore magna aliqua.',
  'Ut enim ad minim veniam, quis **nostrud exercitation** ullamco laboris.',
  'Duis aute irure dolor in reprehenderit in voluptate velit esse cillum.',
  'Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia.',
  'Curabitur pretium tincidunt lacus, *nulla gravida* orci a odio.',
  'Integer in mauris eu nibh euismod gravida, ac pharetra nisl.',
];

const OPTIONS = [
  'Lorem ipsum dolor',
  'Consectetur adipiscing',
  'Eiusmod tempor',
  'Ullamco laboris',
  'Voluptate velit',
  'Occaecat cupidatat',
  'Nulla gravida',
];

/** A cave, a snowfield and a kitchen, one after another, so that a person can see looks change. */
const LOOKS = [
  {
    scene: {
      base: '#14181c',
      second: '#2b3238',
      light: '#c79b62',
      direction: 'left',
      spread: 'focused',
      haze: 'faint',
      texture: 'rough',
    },
    style: { tone: 'amber', glow: true, symbol: 'search' },
  },
  {
    scene: {
      base: '#dce6ee',
      second: '#a9bccb',
      light: '#ffffff',
      direction: 'above',
      spread: 'soft',
      haze: 'dense',
      texture: 'grainy',
    },
    style: { tone: 'blue', glow: false, symbol: 'travel' },
  },
  {
    scene: {
      base: '#4a2f22',
      second: '#7a5238',
      light: '#ffb35c',
      direction: 'below',
      spread: 'soft',
      haze: 'none',
      texture: 'organic',
    },
    style: { tone: 'green', glow: false, symbol: 'craft' },
  },
] as const;

/** `count` entries of a list, starting at an entry that moves with the call. */
const from = (list: readonly string[], call: number, count: number) =>
  Array.from({ length: count }, (_, i) => list[(call + i) % list.length] ?? '');

const write = (path: string, call: number) => ({
  name: 'write_file',
  input: {
    path,
    content: `# ${path}\n\n${from(SENTENCES, call, 2).join(' ')}\n\nRevision ${String(call)}.\n`,
  },
});

/** A setup submits its documents alone. */
const setup = (files: readonly string[]) => ({
  publish: files.map((file) => ({ file, path: file })),
  atHand: [AT_HAND],
});

/** The options of a passage, the first of them in the style given. */
const options = (call: number, style: object) =>
  from(OPTIONS, call, 2 + (call % 4)).map((label, i) =>
    i === 0 ? { label, style } : { label },
  );

const proposal = (call: number, opening: boolean) => ({
  title: opening ? 'Lorem ipsum' : `Dolor sit amet ${String(call)}`,
  passage: {
    text: [
      from(SENTENCES, call, 3).join(' '),
      from(SENTENCES, call + 3, 2).join(' '),
      `${from(SENTENCES, call + 5, 2).join(' ')} _Scripted reply ${String(call)}._`,
    ].join('\n\n'),
  },
  options: options(call, LOOKS[call % LOOKS.length]?.style ?? {}),
  scene: LOOKS[call % LOOKS.length]?.scene,
  publish: (opening ? DOCUMENTS : [AT_HAND]).map((file) => ({
    file,
    path: file,
  })),
  remove: [],
  atHand: [AT_HAND],
});

/**
 * Which step the request is for: the task block after the premise, the only part of the first
 * message that is read.
 */
export function stepOf(
  messages: Messages,
): 'setup' | 'opening' | 'continuation' {
  const content = messages.find((message) => message.role === 'user')?.content;
  const text =
    typeof content === 'string' ? content : JSON.stringify(content ?? '');
  const task = text.slice(text.lastIndexOf('</premise>'));
  if (task.includes('<setup-task>')) {
    return 'setup';
  }
  return task.includes('<opening-task>') ? 'opening' : 'continuation';
}

/** What this reply calls: the workspace writes first, then `submit` once their results are back. */
function toolCalls(messages: Messages, call: number) {
  const step = stepOf(messages);
  const opening = step === 'opening';
  if (!messages.some((message) => message.role === 'tool')) {
    const first = step === 'setup' ? setupDocuments(call) : DOCUMENTS;
    const paths = step === 'continuation' ? [AT_HAND] : first;
    return paths.map((path) => write(path, call));
  }
  const input =
    step === 'setup' ? setup(writtenPaths(messages)) : proposal(call, opening);
  return [{ name: 'submit', input }];
}

/** Records the call and returns its number: its place in the call log when there is one. */
function countCall(bytes: number): number {
  calls += 1;
  const log = process.env.OFFSCREEN_E2E_MODEL_LOG;
  if (!log) {
    return calls;
  }
  appendFileSync(log, `${String(bytes)}\n`);
  return readFileSync(log, 'utf8').split('\n').filter(Boolean).length;
}

/** What the model says in one reply, and why it stops. */
interface Reply {
  readonly delta: object;
  readonly finish: 'stop' | 'tool_calls';
}

const describeScene = (call: number): Reply => ({
  delta: { content: from(SENTENCES, call, 2).join(' ') },
  finish: 'stop',
});

const writePassage = (messages: Messages, call: number): Reply => ({
  delta: {
    tool_calls: toolCalls(messages, call).map(({ name, input }, index) => ({
      index,
      id: `call-${String(call)}-${String(index)}`,
      type: 'function',
      function: { name, arguments: JSON.stringify(input) },
    })),
  },
  finish: 'tool_calls',
});

/** The frames of one reply, as the provider streams them. */
function replyFrames(id: string, { delta, finish }: Reply) {
  const head = {
    id,
    object: 'chat.completion.chunk',
    created: 1,
    model: 'e2e/scripted',
    provider: 'e2e-provider',
  };
  const choice = (part: object, reason: string | null) => ({
    ...head,
    choices: [{ index: 0, delta: part, finish_reason: reason }],
  });
  const usage = {
    prompt_tokens: 4,
    completion_tokens: 3,
    total_tokens: 7,
    // A supplier may state no cost; the call is then rated from its tokens.
    ...(!process.env.OFFSCREEN_E2E_MODEL_NO_COST && { cost: 0.000001 }),
  };
  return [
    choice({ role: 'assistant', content: '' }, null),
    choice(delta, null),
    choice({}, finish),
    { ...head, choices: [], usage },
  ];
}

export function script(wire: Uint8Array): Response {
  const call = countCall(wire.byteLength);
  const { messages, tools } = Request.parse(
    JSON.parse(new TextDecoder().decode(wire)),
  );
  const describes = tools.length === 0;
  if (!describes && !tools.some((tool) => tool.function.name === 'submit')) {
    return new Response('{"error":{"message":"no scripted reply"}}', {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }
  const id = `gen-${randomUUID()}`;
  const reply = describes ? describeScene(call) : writePassage(messages, call);
  const data = replyFrames(id, reply).map(
    (frame) => `data: ${JSON.stringify(frame)}\n\n`,
  );
  return new Response(`${data.join('')}data: [DONE]\n\n`, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'x-generation-id': id },
  });
}

/**
 * The scripted provider's record of one of its generations (WRK-83), as the supplier's generation
 * lookup returns it: the same model, provider and cost as the reply.
 */
export function generation(id: string): Response {
  if (!id.startsWith('gen-')) {
    return new Response('not found', { status: 404 });
  }
  return new Response(
    JSON.stringify({
      data: {
        id,
        model: 'e2e/scripted',
        provider_name: 'e2e-provider',
        is_byok: false,
        cancelled: false,
        finish_reason: 'tool_calls',
        native_tokens_prompt: 4,
        native_tokens_completion: 3,
        total_cost: 0.000001,
      },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}
