/** Direction is stored as a JSON string literal: TEXT cannot hold NUL, JSON escapes it exactly. */
export const encodeDirection = (direction: string): string =>
  JSON.stringify(direction);

export function decodeDirection(stored: string): string {
  const value: unknown = JSON.parse(stored);
  if (typeof value !== 'string') {
    throw new Error('stored direction is not a JSON string');
  }
  return value;
}
