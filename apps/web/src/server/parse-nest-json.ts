import type { ZodType } from 'zod';
import { NestProtocolError } from './nest-errors';

/** Parse a buffered Nest response. Errors carry no payload text (no cause from the body). */
export async function parseNestJson<T>(
  response: Response,
  schema: ZodType<T>,
): Promise<T> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    // The underlying SyntaxError can quote payload text; do not retain it.
    throw new NestProtocolError('Nest response was not JSON');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const paths = parsed.error.issues
      .slice(0, 5)
      .map((issue) => issue.path.join('.') || '<root>')
      .join(', ');
    throw new NestProtocolError(
      `Nest response failed schema validation at: ${paths}`,
    );
  }
  return parsed.data;
}
