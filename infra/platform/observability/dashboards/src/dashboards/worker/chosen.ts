// The Worker's work, kept to the roles and processes chosen at the top of its dashboard.
import { WORKER, type Work } from '../../metrics/work.ts';

/** The filter by which every query keeps to the chosen roles and processes. */
export const CHOSEN =
  'offscreen_worker_role=~"${role:regex}",instance=~"${instance:regex}"';

export const UNITS: Work = {
  ...WORKER,
  counted: `${WORKER.counted},${CHOSEN}`,
};

/** The labels that name a source, and the name of each of its series. */
export const SOURCE = 'offscreen_worker_role, messaging_destination_name';
export const SOURCE_NAME =
  '{{offscreen_worker_role}} {{messaging_destination_name}}';
