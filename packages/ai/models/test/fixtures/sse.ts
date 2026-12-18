// Test-only: re-frames a synthetic OpenRouter `chat.completion` JSON response as the SSE chunk stream the production
// step path (streaming) requests. Error and non-JSON responses pass through unchanged. Erasable TypeScript only.
export type Json = Record<string, unknown>;
interface Message {
  readonly reasoning_details?: unknown;
  readonly content?: unknown;
  readonly tool_calls?: readonly Json[];
}
interface Choice {
  readonly message?: Message;
  readonly finish_reason?: string | null;
}
interface Completion {
  readonly object?: unknown;
  readonly id?: unknown;
  readonly created?: unknown;
  readonly model?: unknown;
  readonly provider?: unknown;
  readonly choices: readonly Choice[];
  readonly usage?: unknown;
}
const encoder = new TextEncoder();

const frame = (
  completion: Completion,
  delta: Json,
  finish: string | null,
): string =>
  `data: ${JSON.stringify({
    id: completion.id,
    object: 'chat.completion.chunk',
    created: completion.created,
    model: completion.model,
    provider: completion.provider,
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;

export async function streamedCompletion(
  response: Response,
): Promise<Response> {
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !type.includes('application/json')) {
    return response;
  }
  const completion = (await response.json()) as Completion;
  if (completion.object !== 'chat.completion') {
    return new Response(JSON.stringify(completion), response);
  }
  const choice = completion.choices[0] ?? {};
  const message = choice.message ?? {};
  const frames: string[] = [
    frame(completion, { role: 'assistant', content: '' }, null),
  ];
  if (
    Array.isArray(message.reasoning_details) &&
    message.reasoning_details.length > 0
  ) {
    frames.push(
      frame(completion, { reasoning_details: message.reasoning_details }, null),
    );
  }
  if (typeof message.content === 'string' && message.content !== '') {
    frames.push(frame(completion, { content: message.content }, null));
  }
  const calls = message.tool_calls ?? [];
  calls.forEach((call, index) =>
    frames.push(
      frame(
        completion,
        {
          tool_calls: [
            {
              index,
              id: call.id,
              type: 'function',
              function: call.function,
            },
          ],
        },
        null,
      ),
    ),
  );
  frames.push(frame(completion, {}, choice.finish_reason ?? 'stop'));
  if (completion.usage !== undefined) {
    frames.push(
      `data: ${JSON.stringify({
        id: completion.id,
        object: 'chat.completion.chunk',
        created: completion.created,
        model: completion.model,
        provider: completion.provider,
        choices: [],
        usage: completion.usage,
      })}\n\n`,
    );
  }
  frames.push('data: [DONE]\n\n');
  const headers = new Headers(response.headers);
  headers.set('content-type', 'text/event-stream');
  headers.delete('content-length');
  return new Response(encoder.encode(frames.join('')), {
    status: 200,
    headers,
  });
}
