// Test-only: re-frames a synthetic OpenRouter `chat.completion` JSON response as the SSE chunk stream the production
// step path (streaming) requests. Error and non-JSON responses pass through unchanged. Erasable TypeScript only.
import { z } from 'zod';
export type Json = Record<string, unknown>;
const completionSchema = z.looseObject({
  object: z.unknown().optional(),
  id: z.unknown().optional(),
  created: z.unknown().optional(),
  model: z.unknown().optional(),
  provider: z.unknown().optional(),
  choices: z
    .array(
      z.looseObject({
        message: z
          .looseObject({
            reasoning_details: z.unknown().optional(),
            content: z.unknown().optional(),
            tool_calls: z.array(z.record(z.string(), z.unknown())).optional(),
          })
          .optional(),
        finish_reason: z.string().nullish(),
      }),
    )
    .optional(),
  usage: z.unknown().optional(),
});
type Completion = z.infer<typeof completionSchema>;
const encoder = new TextEncoder();

function frame(
  completion: Completion,
  delta: Json,
  finish: string | null,
): string {
  return `data: ${JSON.stringify({
    id: completion.id,
    object: 'chat.completion.chunk',
    created: completion.created,
    model: completion.model,
    provider: completion.provider,
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;
}

export async function streamedCompletion(
  response: Response,
): Promise<Response> {
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !type.includes('application/json')) {
    return response;
  }
  const raw: unknown = await response.json();
  const completion = completionSchema.parse(raw);
  if (completion.object !== 'chat.completion') {
    return new Response(JSON.stringify(raw), response);
  }
  const choice = completion.choices?.[0];
  const message = choice?.message;
  const frames: string[] = [
    frame(completion, { role: 'assistant', content: '' }, null),
  ];
  const reasoning = message?.reasoning_details;
  if (Array.isArray(reasoning) && reasoning.length > 0) {
    frames.push(frame(completion, { reasoning_details: reasoning }, null));
  }
  const content = message?.content;
  if (typeof content === 'string' && content !== '') {
    frames.push(frame(completion, { content }, null));
  }
  const calls = message?.tool_calls ?? [];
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
  frames.push(frame(completion, {}, choice?.finish_reason ?? 'stop'));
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
