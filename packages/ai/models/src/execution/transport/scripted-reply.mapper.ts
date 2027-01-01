/** What the scripted model answers: the tools that it asks for at once, and what the supplier states of the call. */
export interface ScriptedReply {
  /** The effect id. */
  readonly id: string;
  readonly model: string;
  readonly provider: string;
  readonly tokens: { readonly input: number; readonly output: number };
  readonly costUsd: number;
  readonly calls: readonly {
    readonly name: string;
    readonly input: unknown;
  }[];
}

/** The reply as the supplier streams it (MOD-211). */
export function createScriptedReply({
  id,
  model,
  provider,
  tokens,
  costUsd,
  calls,
}: ScriptedReply): Response {
  const head = {
    id,
    object: 'chat.completion.chunk',
    created: 1,
    model,
    provider,
  };
  const delta = {
    role: 'assistant',
    content: '',
    tool_calls: calls.map(({ name, input }, index) => ({
      index,
      id: `call-${id}-${String(index)}`,
      type: 'function',
      function: { name, arguments: JSON.stringify(input) },
    })),
  };
  const frames = [
    { choices: [{ index: 0, delta, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
    {
      choices: [],
      usage: {
        prompt_tokens: tokens.input,
        completion_tokens: tokens.output,
        total_tokens: tokens.input + tokens.output,
        cost: costUsd,
      },
    },
  ].map((frame) => `data: ${JSON.stringify({ ...head, ...frame })}\n\n`);
  return new Response(`${frames.join('')}data: [DONE]\n\n`, {
    headers: { 'content-type': 'text/event-stream', 'x-generation-id': id },
  });
}
