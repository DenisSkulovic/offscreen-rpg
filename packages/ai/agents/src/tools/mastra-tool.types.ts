import type { z } from 'zod';

/** The shape the bindings rely on in a Mastra tool. */
export interface MastraTool {
  description?: string;
  inputSchema: z.ZodObject;
  execute(input: unknown, context: unknown): Promise<unknown>;
}
