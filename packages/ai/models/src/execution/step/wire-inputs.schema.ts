import { z } from 'zod';

export type WireSettings = z.infer<typeof wireSettingsSchema>;

/**
 * The settings of a request's bytes, a closed list: parsing drops every other member, so that no text
 * reaches a record through a member that nobody listed (MOD-191, MOD-193).
 */
export const wireSettingsSchema = z.object({
  max_tokens: z.json().optional(),
  tool_choice: z.json().optional(),
  provider: z.json().optional(),
  usage: z.json().optional(),
  reasoning: z.json().optional(),
  stream: z.json().optional(),
  stream_options: z.json().optional(),
});

/** What is read of a request's bytes apart from its settings; a tool stays as it is sent. */
export const wireRequestSchema = z.looseObject({
  model: z.string(),
  tools: z.array(z.unknown()).optional(),
  response_format: z.unknown().optional(),
});

export const wireToolSchema = z.object({
  function: z.object({ name: z.string() }),
});
