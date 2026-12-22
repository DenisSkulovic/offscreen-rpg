// The provider-free sender (local development and e2e) of `MODELS_SCRIPT_MODULE`: one Story Play
// `submit` call (or, for `DOCUMENTS_PREMISE`, file writes before it) framed as the provider's
// completion stream, with the supplier's generation id and cost. Every call is recorded. A request
// that does not offer `submit` is refused.
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';

let calls = 0;

/** A premise holding these words makes the opening write and publish two ordinary documents. */
const DOCUMENTS_PREMISE = 'The keeper keeps two notebooks.';
const DOCUMENTS = ['bell-log.md', 'tide-table.md'];

/** @param {number} call @param {readonly string[]} documents */
const proposal = (call, documents) => ({
  passage: {
    text: `The bell rings beneath the tide (scripted reply ${call}).`,
  },
  options: [
    { label: 'Go down to the water' },
    { label: 'Wake the keeper' },
    { label: 'Wait for the bell' },
  ],
  publish: documents.map((file) => ({ file, path: file, spoiler: false })),
  remove: [],
  atHand: [],
});

/**
 * What this reply calls: `submit` alone, after one reply that writes the documents when the opening
 * of a story with the documents premise has no file yet.
 * @param {string} body @param {readonly { role: string }[] | undefined} messages
 * @param {number} call
 */
function toolCalls(body, messages, call) {
  const wanted =
    body.includes(DOCUMENTS_PREMISE) && body.includes('<opening-task>');
  const written = messages?.some((message) => message.role === 'tool');
  if (wanted && !written) {
    return DOCUMENTS.map((path) => ({
      name: 'write_file',
      input: { path, content: `# ${path}\n\nNotes kept in ${path}.\n` },
    }));
  }
  return [{ name: 'submit', input: proposal(call, wanted ? DOCUMENTS : []) }];
}

/** @param {Uint8Array} wire */
export function script(wire) {
  const log = process.env.OFFSCREEN_E2E_MODEL_LOG;
  let call = ++calls;
  if (log) {
    appendFileSync(log, `${wire.byteLength}\n`);
    call = readFileSync(log, 'utf8').split('\n').filter(Boolean).length;
  }
  const body = new TextDecoder().decode(wire);
  const request = JSON.parse(body);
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
        tool_calls: toolCalls(body, request.messages, call).map(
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
        cost: 0.000001,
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
 * lookup returns it: the same model, provider and cost as the reply, so Models qualifies the charge.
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
