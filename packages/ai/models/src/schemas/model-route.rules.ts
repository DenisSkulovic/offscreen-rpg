import type { ModelSettings } from './model-settings.schema.js';

/** What the cost of a model's calls is booked under, and the host that carries them out (MOD-182). */
export function toModelRoute({
  supplier,
  modelId,
  providerId,
}: ModelSettings): {
  readonly source: 'llm';
  readonly provider: string;
  readonly item: string;
  readonly host: string;
} {
  return {
    source: 'llm',
    provider: supplier,
    item: modelId,
    host: providerId,
  };
}
