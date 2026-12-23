import type { MastraTool } from './mastra-tool.types.js';

/** Mastra's published tool types disagree with each other, so the shape this binding relies on is checked. */
export function isMastraTool(value: unknown): value is MastraTool {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const schema: unknown = Reflect.get(value, 'inputSchema');
  return (
    typeof schema === 'object' &&
    schema !== null &&
    typeof Reflect.get(schema, 'shape') === 'object' &&
    typeof Reflect.get(schema, 'safeParse') === 'function' &&
    typeof Reflect.get(value, 'execute') === 'function'
  );
}
