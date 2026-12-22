// The provider-free sender (local development and e2e) of `MODELS_SCRIPT_MODULE`: the writer of
// scripted stories (DEV-16, DEV-17), framed as the provider's completion stream, with the supplier's
// generation id and cost. It never reads the prompts: an attempt writes to the workspace, then
// calls `submit` with lorem ipsum. Every call is recorded. A request that does not offer `submit`
// is refused.
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';

// Without a call log the count starts at this process's start time, so a restarted Worker writes anew.
let calls = Math.floor(Date.now() / 1000);

/** The two documents an opening writes; a continuation revises the first, which stays at hand. */
const AT_HAND = 'lorem-notes.md';
const DOCUMENTS = [AT_HAND, 'ipsum-places.md'];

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

/**
 * `count` entries of a list, starting at an entry that moves with the call.
 * @param {readonly string[]} list @param {number} call @param {number} count
 */
const from = (list, call, count) =>
  Array.from({ length: count }, (_, i) => list[(call + i) % list.length]);

/** @param {string} path @param {number} call */
const write = (path, call) => ({
  name: 'write_file',
  input: {
    path,
    content: `# ${path}\n\n${from(SENTENCES, call, 2).join(' ')}\n\nRevision ${call}.\n`,
  },
});

/** @param {number} call @param {boolean} opening */
const proposal = (call, opening) => ({
  title: opening ? 'Lorem ipsum' : `Dolor sit amet ${call}`,
  passage: {
    text: [
      from(SENTENCES, call, 3).join(' '),
      from(SENTENCES, call + 3, 2).join(' '),
      `${from(SENTENCES, call + 5, 2).join(' ')} _Scripted reply ${call}._`,
    ].join('\n\n'),
  },
  options: from(OPTIONS, call, 2 + (call % 4)).map((label) => ({ label })),
  publish: (opening ? DOCUMENTS : [AT_HAND]).map((file) => ({
    file,
    path: file,
    spoiler: false,
  })),
  remove: [],
  atHand: [AT_HAND],
});

/**
 * Whether the request is an opening: the task block after the premise, the only part of the first
 * message that is read.
 * @param {readonly { role: string, content?: unknown }[]} messages
 */
function isOpening(messages) {
  const content = messages.find((message) => message.role === 'user')?.content;
  const text =
    typeof content === 'string' ? content : JSON.stringify(content ?? '');
  return text.slice(text.lastIndexOf('</premise>')).includes('<opening-task>');
}

/**
 * What this reply calls: the workspace writes first, then `submit` once their results are back.
 * @param {readonly { role: string, content?: unknown }[]} messages @param {number} call
 */
function toolCalls(messages, call) {
  const opening = isOpening(messages);
  if (!messages.some((message) => message.role === 'tool')) {
    return (opening ? DOCUMENTS : [AT_HAND]).map((path) => write(path, call));
  }
  return [{ name: 'submit', input: proposal(call, opening) }];
}

/** @param {Uint8Array} wire */
export function script(wire) {
  const log = process.env.OFFSCREEN_E2E_MODEL_LOG;
  let call = ++calls;
  if (log) {
    appendFileSync(log, `${wire.byteLength}\n`);
    call = readFileSync(log, 'utf8').split('\n').filter(Boolean).length;
  }
  const request = JSON.parse(new TextDecoder().decode(wire));
  const offered = request.tools?.some(
    (tool) => tool.function.name === 'submit',
  );
  if (!offered)
    return new Response('{"error":{"message":"no scripted reply"}}', {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  const id = `gen-${randomUUID()}`;
  const head = {
    id,
    object: 'chat.completion.chunk',
    created: 1,
    model: 'e2e/scripted',
    provider: 'e2e-provider',
  };
  const choice = (delta, finish) => ({
    ...head,
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  const frames = [
    choice({ role: 'assistant', content: '' }, null),
    choice(
      {
        tool_calls: toolCalls(request.messages ?? [], call).map(
          ({ name, input }, index) => ({
            index,
            id: `call-${call}-${index}`,
            type: 'function',
            function: { name, arguments: JSON.stringify(input) },
          }),
        ),
      },
      null,
    ),
    choice({}, 'tool_calls'),
    {
      ...head,
      choices: [],
      usage: {
        prompt_tokens: 4,
        completion_tokens: 3,
        total_tokens: 7,
        // A supplier may state no cost; the call is then rated from its tokens.
        ...(!process.env.OFFSCREEN_E2E_MODEL_NO_COST && { cost: 0.000001 }),
      },
    },
  ];
  return new Response(
    `${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`,
    {
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'x-generation-id': id },
    },
  );
}

/**
 * The scripted provider's record of one of its generations (WRK-50), as the supplier's generation
 * lookup returns it: the same model, provider and cost as the reply.
 * @param {string} id
 */
export function generation(id) {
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
