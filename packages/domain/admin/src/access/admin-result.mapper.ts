import type { AdminRefusalCode } from '../schemas/index.js';
import type { AdminRefusal } from './admin-result.types.js';

export const succeeded = <T>(value: T) => ({ ok: true as const, value });
export const refused = (code: AdminRefusalCode): AdminRefusal => ({
  ok: false,
  code,
});
