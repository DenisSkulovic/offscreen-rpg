import { createHash, timingSafeEqual } from 'node:crypto';

export function digestAccessToken(token: string): string {
  return createHash('sha256').update(Buffer.from(token, 'utf8')).digest('hex');
}

export function sha256HexEqual(expected: string, actual: string): boolean {
  const left = Buffer.from(expected, 'utf8');
  const right = Buffer.from(actual, 'utf8');
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}