import type { z } from 'zod';

/** The shape the bindings rely on in a Mastra tool. */
export interface MastraTool {
  description?: string;
  inputSchema: z.ZodObject;
  execute(input: unknown, context: unknown): Promise<unknown>;
}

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
