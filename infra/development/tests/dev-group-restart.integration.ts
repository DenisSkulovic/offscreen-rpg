// What the development Grafana group does when a member is down and after a restart
// (infra/platform/observability/dev/REQUIREMENTS.md), on a disposable copy of its own.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  afterAll,
  beforeAll,
  describe,
  onTestFinished,
  test,
  vi,
} from 'vitest';
import { DASHBOARDS, DevGroup, eventually } from './dev-group.fixture.ts';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 420_000 });

let group: DevGroup;

beforeAll(async () => {
  group = await DevGroup.create();
  await group.start();
});

afterAll(() => group.files.remove());

test('OBG-26 with Loki stopped, the Collector keeps accepting and metrics keep arriving', async () => {
  await group.files.compose('stop', 'loki');
  onTestFinished(async () => {
    await group.files.compose('start', 'loki');
  });
  await group.produce('game-api');
  await group.measured('http_server_request_duration_seconds_count');
});

describe('OBG-22 a restarted group', () => {
  let sent: string;

  beforeAll(async () => {
    sent = await group.produce('game-api');
    await group.arrived(`{service_name="game-api"} | requestId="${sent}"`);
    const overview = join(DASHBOARDS, 'overview.json');
    group.files.write(
      overview,
      readFileSync(join(group.files.folder, overview), 'utf8').replace(
        /"title": "[^"]*Overview"/,
        '"title": "Changed in the checkout"',
      ),
    );
    await group.files.compose('restart');
    await group.ready();
  });

  test('OBG-10 keeps the data', async () => {
    const kept = await group.logs(
      `{service_name="game-api"} | requestId="${sent}"`,
    );
    assert.equal(kept.length, 1);
  });

  test('uses the files now in the checkout', async () => {
    await eventually(async () => {
      assert.match(
        await group.read('/api/dashboards/uid/offscreen-overview'),
        /"title":"Changed in the checkout"/,
      );
    });
  });
});
