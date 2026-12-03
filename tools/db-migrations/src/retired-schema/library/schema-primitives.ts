import { customType } from 'drizzle-orm/pg-core';

export const INT31_MAX = 2_147_483_647;
export const GENERATION_MAX = 9_007_199_254_740_991;

export const cText = customType<{ data: string; driverData: string }>({
  dataType: () => 'text COLLATE "C"',
});
