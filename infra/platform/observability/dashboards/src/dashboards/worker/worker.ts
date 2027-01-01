// The Worker dashboard: which role, source or Activity of the Worker is full, fails, is slow or has lost
// its source.
import type { Page } from '../../builders/page.ts';
import { failures } from './failures.ts';
import { byActivity, byRoleAndSource, stopping } from './breakdown.ts';
import { capacity, sources } from './capacity.ts';
import { now, overTime } from './units.ts';

export const worker: Page = {
  name: 'worker',
  title: 'Offscreen | Worker',
  level: 'service',
  variables: [
    {
      name: 'role',
      label: 'Role',
      values:
        'label_values(offscreen_worker_unit_limit{service_name="game-worker"}, offscreen_worker_role)',
    },
    {
      name: 'instance',
      label: 'Instance',
      values:
        'label_values(offscreen_worker_unit_limit{service_name="game-worker",offscreen_worker_role=~"${role:regex}"}, instance)',
    },
  ],
  rows: [
    now,
    overTime,
    capacity,
    sources,
    byRoleAndSource,
    byActivity,
    stopping,
    failures,
  ],
};
