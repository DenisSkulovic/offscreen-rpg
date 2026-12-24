// Ports and generated secrets.
import { randomBytes } from 'node:crypto';

export const SECRET = /^[A-Za-z0-9_-]{43}$/;

/** Legacy E1 bound: decimal 1..65535 (DB-only compatibility). */
export function legacyPort(value: string, label: string): number {
  if (
    !/^[0-9]{1,5}$/.test(value) ||
    Number(value) < 1 ||
    Number(value) > 65535
  ) {
    throw new Error(`${label} must be a decimal port from 1 to 65535`);
  }
  return Number(value);
}

/** New ports: exact decimal 1024..65535 with no leading zero. */
export function port(value: string | undefined, label: string): number {
  if (
    value === undefined ||
    !/^[1-9][0-9]{3,4}$/.test(value) ||
    Number(value) < 1024 ||
    Number(value) > 65535
  ) {
    throw new Error(
      `${label} must be an exact decimal port from 1024 to 65535`,
    );
  }
  return Number(value);
}

export function secret(): string {
  return randomBytes(32).toString('base64url');
}
