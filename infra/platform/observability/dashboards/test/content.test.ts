// Specification tests of the dashboards (../REQUIREMENTS.md) that need no running group. What needs one
// is in infra/development/tests/dev-group.integration.ts.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { describe, it } from 'vitest';
import { z } from 'zod';
import { DASHBOARDS, render } from '../src/dashboards.ts';

const SHARED = new URL('../shared/', import.meta.url);

/** Where a dashboard's file holds its `uid`. */
const Resource = z.object({ metadata: z.object({ name: z.string() }) });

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
    'GRF-28 every metric that may be sent is drawn, read by an alert rule or listed with its reason',
  );
  it.todo('GRF-29 every dashboard marks the start of every process');
  it.todo(
    'GRF-30 every dashboard offers the environment, service and instance that apply, and its queries filter by them',
  );
  it.todo('GRF-33 the title and the folder say Storyhand');

  it.each(DASHBOARDS.map(({ name }) => name))(
    'GRF-27 the committed file is what the source generates: %s',
    async (name) => {
      const dashboard = DASHBOARDS.find((each) => each.name === name);
      const committed = await readFile(new URL(`${name}.json`, SHARED), 'utf8');
      assert.equal(committed, dashboard && (await render(dashboard)));
    },
  );

  it('GRF-27 no file is committed without its source', async () => {
    assert.deepEqual(
      (await readdir(SHARED)).sort(),
      DASHBOARDS.map(({ name }) => `${name}.json`).sort(),
    );
  });

  it('GRF-26 every uid is offscreen-<name>, and no two are equal', async () => {
    const uids = await Promise.all(
      DASHBOARDS.map(async (dashboard) => {
        const { metadata } = Resource.parse(
          JSON.parse(await render(dashboard)),
        );
        assert.equal(metadata.name, `offscreen-${dashboard.name}`);
        return metadata.name;
      }),
    );
    assert.equal(new Set(uids).size, uids.length);
  });
});
