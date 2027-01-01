// The Worker dashboard: the Activities and attempts as log records count them, and the units of work by
// role and source.
import type { Page } from '../../builders/page.ts';
import { attempts } from './attempts.ts';
import { units } from './units.ts';

export const worker: Page = {
  name: 'worker',
  title: 'Offscreen | Worker',
  level: 'service',
  rows: [attempts, units],
};
