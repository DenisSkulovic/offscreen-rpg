import { expect, test } from 'vitest';
import { canRead } from './read-access.rules.js';

const active = { retiredAt: null };
const retired = { retiredAt: '2026-01-01T00:00:00Z' };

test.each([
  { role: 'owner', allowed: true },
  { role: 'editor', allowed: true },
  { role: 'reader', allowed: true },
  { role: undefined, allowed: false },
])(
  'DC-5 DC-46 DC-143 whether the role $role reads an active collection is $allowed',
  ({ role, allowed }) => {
    expect(canRead(active, role)).toBe(allowed);
  },
);

test.each([
  { role: 'owner', allowed: true },
  { role: 'editor', allowed: false },
  { role: 'reader', allowed: false },
  { role: undefined, allowed: false },
])(
  'DC-9 DC-104 whether the role $role reads a retired collection is $allowed',
  ({ role, allowed }) => {
    expect(canRead(retired, role)).toBe(allowed);
  },
);
