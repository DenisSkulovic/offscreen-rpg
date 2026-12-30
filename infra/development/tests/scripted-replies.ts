// Reads the scripted writer's replies as the Models package does, for its unit and integration tests.
import assert from 'node:assert/strict';
import { z } from 'zod';

export type Writer = (wire: Uint8Array) => Response;

const Frame = z.object({
  choices: z.array(
    z.object({
      delta: z.object({
        content: z.string().optional(),
        tool_calls: z
          .array(
            z.object({
              function: z.object({ name: z.string(), arguments: z.string() }),
            }),
          )
          .default([]),
      }),
    }),
  ),
  usage: z.record(z.string(), z.number()).optional(),
});

const Write = z.object({ path: z.string(), content: z.string() });

const Proposal = z.object({
  title: z.string(),
  passage: z.object({ text: z.string() }),
  options: z
    .array(z.object({ label: z.string(), style: z.unknown().optional() }))
    .default([]),
  scene: z.unknown().optional(),
  publish: z.array(z.object({ file: z.string(), path: z.string() })),
  remove: z.array(z.string()),
  atHand: z.array(z.string()),
  ends: z.unknown().optional(),
  pictures: z
    .array(z.object({ title: z.string(), prompt: z.string() }))
    .optional(),
});
export type SubmittedProposal = z.infer<typeof Proposal>;

/** A completion request with this first user message, after `results` tool results. */
export const request = (
  userInput: string,
  {
    system = 'Write plainly.',
    results = 0,
    written = [],
    tools = ['write_file', 'submit'],
  }: {
    system?: string;
    results?: number;
    /** The calls of an earlier reply, sent back with their results as a runtime does. */
    written?: readonly { name: string; input: unknown }[];
    tools?: readonly string[];
  } = {},
): Uint8Array =>
  new TextEncoder().encode(
    JSON.stringify({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userInput },
        ...(written.length === 0
          ? []
          : [
              {
                role: 'assistant',
                content: null,
                tool_calls: written.map(({ name, input }, index) => ({
                  id: `call-${String(index)}`,
                  type: 'function',
                  function: { name, arguments: JSON.stringify(input) },
                })),
              },
            ]),
        ...Array.from({ length: results || written.length }, (_, index) => ({
          role: 'tool',
          tool_call_id: `call-${String(index)}`,
          content: 'ok',
        })),
      ],
      tools: tools.map((name) => ({ type: 'function', function: { name } })),
    }),
  );

/** The frames of an accepted reply. */
export async function framesOf(response: Response) {
  assert.equal(response.status, 200);
  return (await response.text())
    .split('\n\n')
    .filter((line) => line.startsWith('data: {'))
    .map((line) => Frame.parse(JSON.parse(line.slice('data: '.length))));
}

export async function toolCallsOf(response: Response) {
  return (await framesOf(response))
    .flatMap(({ choices }) => choices.flatMap(({ delta }) => delta.tool_calls))
    .map(({ function: { name, arguments: input } }) => ({
      name,
      input: z.unknown().parse(JSON.parse(input)),
    }));
}

/** An attempt's two replies: the workspace writes, then the submission. */
export async function attempt(
  writer: Writer,
  userInput: string,
  system?: string,
) {
  const framing = system === undefined ? {} : { system };
  const first = await toolCallsOf(writer(request(userInput, framing)));
  assert.ok(first.every(({ name }) => name === 'write_file'));
  const second = await toolCallsOf(
    writer(request(userInput, { ...framing, written: first })),
  );
  assert.deepEqual(
    second.map(({ name }) => name),
    ['submit'],
  );
  return {
    writes: first.map(({ input }) => Write.parse(input)),
    proposal: Proposal.parse(second[0]?.input),
  };
}
