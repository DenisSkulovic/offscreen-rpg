import type { UsageScope } from '@offscreen/admin/schemas';

/** What a scope covers: all spending, a kind of usage, a supplier or a model. */
export function describeScope({ source, provider, item }: UsageScope): string {
  if (item !== null) {
    return `model ${item} (${source ?? ''} via ${provider ?? ''})`;
  }
  if (provider !== null) {
    return source === null
      ? `supplier ${provider}`
      : `supplier ${provider} for ${source}`;
  }
  return source === null ? 'all spending' : `kind of usage ${source}`;
}
