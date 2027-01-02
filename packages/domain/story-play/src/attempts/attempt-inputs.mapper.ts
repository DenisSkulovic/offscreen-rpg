import { z } from 'zod';
import {
  DATA_COLLECTIONS,
  REASONING_EFFORTS,
  TOOL_CHOICES,
  toLabel,
  TOOLS,
} from './attempt-trace.rules.js';
import type { BookedNames } from './attempt-trace.types.js';
import type { AttemptRecord } from '../story/attempt-end.types.js';

/** A value that is not of its form is left out, and with it nothing else (SP-487). */
const optional = <T extends z.ZodType>(form: T) =>
  form.optional().catch(undefined);

const digest = optional(z.string().regex(/^[0-9a-f]{64}$/));
const count = optional(z.int().nonnegative());
const flag = optional(z.boolean());
const label = optional(z.string());
const price = optional(z.number().nonnegative());

const recordedSchema = z.object({
  instructions: optional(
    z.object({
      fixed: digest,
      turn: digest,
      storytellerPrompt: digest,
      profile: optional(z.uuid()),
    }),
  ),
  model: label,
  tools: optional(z.array(optional(z.object({ name: z.string(), digest })))),
  output: digest,
  settings: optional(
    z.object({
      max_tokens: count,
      // A choice of one tool is no label.
      tool_choice: z.json().optional(),
      provider: optional(
        z.object({
          only: optional(z.array(z.string())),
          allow_fallbacks: flag,
          require_parameters: flag,
          data_collection: label,
          zdr: flag,
          max_price: optional(
            z.object({ prompt: price, completion: price, request: price }),
          ),
        }),
      ),
      usage: optional(z.object({ include: flag })),
      reasoning: optional(z.object({ effort: label })),
      stream: flag,
      stream_options: optional(z.object({ include_usage: flag })),
    }),
  ),
});

type Recorded = z.infer<typeof recordedSchema>;
type Attributes = AttemptRecord['attributes'];

const toMicrousd = (usd: number | undefined) =>
  usd === undefined ? undefined : Math.round(usd * 1e6);

const toFlag = (value: boolean | undefined) =>
  value === undefined ? undefined : String(value);

/** What a call was sent with, copied from its record; nothing where it holds none (SP-487). */
export function toSentAttributes(
  inputs: unknown,
  names: BookedNames,
): Attributes {
  const recorded = recordedSchema.safeParse(inputs).data;
  if (recorded === undefined) {
    return {};
  }
  const { instructions, model, tools, output, settings } = recorded;
  return {
    'llm.prompt_template.version': instructions?.fixed,
    'offscreen.input.turn': instructions?.turn,
    'offscreen.input.storyteller_prompt': instructions?.storytellerPrompt,
    'offscreen.input.profile': instructions?.profile,
    'offscreen.input.model': toLabel(names.models, model, 'other'),
    ...Object.fromEntries(
      (tools ?? []).flatMap((tool) =>
        tool === undefined
          ? []
          : [
              [
                `offscreen.input.tool.${TOOLS.includes(tool.name) ? tool.name : 'unknown'}`,
                tool.digest,
              ],
            ],
      ),
    ),
    'offscreen.input.output': output,
    ...toSettingAttributes(settings, names),
  };
}

function toSettingAttributes(
  settings: Recorded['settings'],
  names: BookedNames,
): Attributes {
  if (settings === undefined) {
    return {};
  }
  const { tool_choice: choice, provider, reasoning } = settings;
  return {
    'offscreen.input.setting.max_tokens': settings.max_tokens,
    'offscreen.input.setting.tool_choice':
      choice === undefined
        ? undefined
        : toLabel(
            TOOL_CHOICES,
            typeof choice === 'string' ? choice : 'other',
            'other',
          ),
    'offscreen.input.setting.reasoning': toLabel(
      REASONING_EFFORTS,
      reasoning?.effort,
      'other',
    ),
    ...toRoutingAttributes(provider, names),
    'offscreen.input.setting.usage_included': toFlag(settings.usage?.include),
    'offscreen.input.setting.stream': toFlag(settings.stream),
    'offscreen.input.setting.stream_usage': toFlag(
      settings.stream_options?.include_usage,
    ),
  };
}

/** What the routing of a request asks of its supplier. */
function toRoutingAttributes(
  provider: NonNullable<Recorded['settings']>['provider'],
  names: BookedNames,
): Attributes {
  if (provider === undefined) {
    return {};
  }
  const { only, max_price: highest } = provider;
  return {
    'offscreen.input.setting.host':
      only &&
      toLabel(names.hosts, only.length === 1 ? only[0] : 'other', 'other'),
    'offscreen.input.setting.data_collection': toLabel(
      DATA_COLLECTIONS,
      provider.data_collection,
      'other',
    ),
    'offscreen.input.setting.max_price_prompt_microusd': toMicrousd(
      highest?.prompt,
    ),
    'offscreen.input.setting.max_price_completion_microusd': toMicrousd(
      highest?.completion,
    ),
    'offscreen.input.setting.max_price_request_microusd': toMicrousd(
      highest?.request,
    ),
    'offscreen.input.setting.allow_fallbacks': toFlag(provider.allow_fallbacks),
    'offscreen.input.setting.require_parameters': toFlag(
      provider.require_parameters,
    ),
    'offscreen.input.setting.zero_retention': toFlag(provider.zdr),
  };
}
