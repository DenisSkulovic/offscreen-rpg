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
  options: z.array(z.object({ label: z.string() })),
  publish: z.array(z.object({ file: z.string(), path: z.string() })),
  remove: z.array(z.string()),
  atHand: z.array(z.string()),
});
export type SubmittedProposal = z.infer<typeof Proposal>;

/** A completion request with this first user message, after `results` tool results. */
export const request = (
  userInput: string,
  {
    system = 'Write plainly.',
    results = 0,
    tools = ['write_file', 'submit'],
  }: {
    system?: string;
    results?: number;
    tools?: readonly string[];
  } = {},
): Uint8Array =>
  new TextEncoder().encode(
    JSON.stringify({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userInput },
        ...Array.from({ length: results }, (_, index) => ({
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

async function toolCallsOf(response: Response) {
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
    writer(request(userInput, { ...framing, results: first.length })),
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
