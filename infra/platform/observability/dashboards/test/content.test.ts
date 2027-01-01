// Specification tests of the dashboards (../REQUIREMENTS.md) that need no running group. What needs one
// is in infra/development/tests/dev-group.integration.ts.
import { describe, it } from 'vitest';

describe('the dashboards', () => {
  it.todo(
    'GRF-1 the dashboards are the eight of the three levels, and no other',
  );
  it.todo(
    'GRF-2 every dashboard links to Home and to the dashboards of its level, keeping time and variables',
  );
  it.todo(
    'GRF-3 a service’s row on Home links to its dashboard, and that to Dependencies and Node runtime',
  );
  it.todo(
    'GRF-5 Home shows one row for each service: rate, share of failures, duration, last report',
  );
  it.todo('GRF-7 the API has a dashboard of its own, with failures as a share');
  it.todo('GRF-8 GRF-9 Web has a dashboard of its own');
  it.todo('GRF-13 the Worker dashboard draws the Activities from metrics');
  it.todo(
    'GRF-14 the Storyteller dashboard shows the share of failed attempts and their duration',
  );
  it.todo(
    'GRF-17 the Dependencies dashboard shows rate, failures and duration of each dependency',
  );
  it.todo(
    'GRF-19 the Node runtime dashboard shows the time spent in garbage collection',
  );
  it.todo('GRF-24 every panel has a description and a unit');
  it.todo(
    'GRF-25 every dashboard has the same time range, refresh, tags of its level and order of variables',
  );
  it.todo(
    'GRF-26 every uid is offscreen-<name> and unique, with the title and folder of Storyhand',
  );
  it.todo(
    'GRF-27 a committed file that differs from what the source generates is refused',
  );
  it.todo(
    'GRF-28 every metric that may be sent is drawn, read by an alert rule or listed with its reason',
  );
  it.todo('GRF-29 every dashboard marks the start of every process');
  it.todo(
    'GRF-30 every dashboard offers the environment, service and instance that apply, and its queries filter by them',
  );
  it.todo('GRF-33 the title and the folder say Storyhand');
});
