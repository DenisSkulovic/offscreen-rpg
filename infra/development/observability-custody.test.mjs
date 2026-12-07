// Source-only: a fake Docker runner and fake filesystem; the health tests use a loopback stub server.
// No daemon is contacted.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import {
  SERVICE_SPECS,
  main,
  waitForGrafana,
} from './observability-custody.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ROOT = '/home/u/proj';
const PROJECT = 'offscreen-x';
const NET = `${PROJECT}_observability`;
const NET_ID = 'e'.repeat(64);
const FOREIGN = 'f'.repeat(64);
const ARGS = [ROOT, 'default', PROJECT, '14317', '13000'];
const idOf = (i) => String(i + 1).repeat(64);
const imageId = (i) => `sha256:${idOf(i)}`;

test('literal specs match the Compose file', () => {
  const doc = parse(readFileSync(`${repo}/compose.observability.yaml`, 'utf8'));
  assert.deepEqual(
    Object.keys(doc.services),
    SERVICE_SPECS.map((s) => s.service),
  );
  assert.deepEqual(Object.keys(doc.networks), ['observability']);
  assert.deepEqual(
    Object.keys(doc.volumes),
    SERVICE_SPECS.flatMap((s) => (s.volume ? [s.volume.name] : [])),
  );
  const envPort = { otlpPort: 'OTLP_PORT', grafanaPort: 'GRAFANA_PORT' };
  for (const spec of SERVICE_SPECS) {
    const service = doc.services[spec.service];
    assert.equal(service.image, spec.image);
    assert.equal(
      service.user,
      spec.user === 'process'
        ? '${OBS_UID:?required}:${OBS_GID:?required}'
        : undefined,
    );
    assert.deepEqual(
      service.group_add,
      spec.processGroup ? ['${OBS_GID:?required}'] : undefined,
    );
    assert.deepEqual(
      service.ports,
      spec.port
        ? [
            `127.0.0.1:\${${envPort[spec.port.from]}:?required}:${spec.port.container.split('/')[0]}`,
          ]
        : undefined,
    );
    const volumes = service.volumes.filter((v) => v.type === 'volume');
    assert.deepEqual(
      volumes.map((v) => ({ name: v.source, target: v.target })),
      spec.volume ? [spec.volume] : [],
    );
    const binds = service.volumes.filter((v) => v.type === 'bind');
    assert.ok(binds.every((v) => v.read_only === true));
    assert.deepEqual(
      binds.map((v) => ({
        source: v.source.replace(/^\.\//, ''),
        target: v.target,
      })),
      spec.binds,
    );
  }
});

/** A fully present, running group; each case changes one property. */
function world() {
  const containers = SERVICE_SPECS.map((spec, i) => ({
    id: idOf(i),
    name: `/${PROJECT}-${spec.service}-1`,
    labels: {
      'com.docker.compose.project': PROJECT,
      'com.docker.compose.service': spec.service,
      'com.docker.compose.project.working_dir': ROOT,
      'com.docker.compose.project.config_files': `${ROOT}/compose.observability.yaml`,
      'com.docker.compose.container-number': '1',
      'com.docker.compose.oneoff': 'False',
    },
    image: spec.image,
    imageId: imageId(i),
    user: spec.user === 'process' ? '1000:1001' : '472',
    groups: spec.processGroup ? ['1001'] : null,
    ports: spec.port
      ? {
          [spec.port.container]: [
            {
              HostIp: '127.0.0.1',
              HostPort: spec.port.from === 'otlpPort' ? '14317' : '13000',
            },
          ],
        }
      : {},
    mounts: [
      ...(spec.volume
        ? [
            {
              Type: 'volume',
              Name: `${PROJECT}_${spec.volume.name}`,
              Destination: spec.volume.target,
              RW: true,
            },
          ]
        : []),
      ...spec.binds.map((b) => ({
        Type: 'bind',
        Source: `${ROOT}/${b.source}`,
        Destination: b.target,
        RW: false,
      })),
    ],
    networks: { [NET]: { NetworkID: NET_ID } },
    status: 'running',
    health: null,
  }));
  return {
    containers,
    volumes: SERVICE_SPECS.flatMap((s, i) =>
      s.volume
        ? [{ name: `${PROJECT}_${s.volume.name}`, holders: [idOf(i)], i: s }]
        : [],
    ),
    network: true,
    extraNetworkHolders: [],
    endpoints: Object.fromEntries(containers.map((c) => [c.id, {}])),
    missing: new Set(),
    host: 'unix:///var/run/docker.sock',
    fail: null,
    calls: [],
  };
}

function deps(w) {
  const present = () => w.containers.filter(Boolean);
  const lines = (list) => list.map((l) => `${l}\n`).join('');
  const run = (args) => {
    w.calls.push(args);
    const text = args.join(' ');
    if (w.fail && text.includes(w.fail)) throw new Error('SECRET-OUTPUT');
    if (args[0] === 'context') return `${w.host}|false\n`;
    assert.deepEqual(args.slice(0, 2), ['--context', 'default']);
    const [, , a, b] = args;
    const last = args.at(-1);
    const filters = args.flatMap((x, i) =>
      args[i - 1] === '--filter' ? [x] : [],
    );
    if (a === 'ps' && filters[0].startsWith('label=')) {
      const service = filters[1].split('=')[2];
      return lines(
        present()
          .filter((c) => c.name === `/${PROJECT}-${service}-1`)
          .map((c) => c.id),
      );
    }
    if (a === 'container' && b === 'ls') {
      const name = filters[0].slice('name=^'.length, -1);
      return lines(
        present()
          .filter((c) => c.name === name)
          .map((c) => c.id),
      );
    }
    if (a === 'ps' && filters[0].startsWith('volume=')) {
      const volume = w.volumes.find((v) => `volume=${v.name}` === filters[0]);
      return lines(volume?.holders ?? []);
    }
    if (a === 'ps')
      return lines([...present().map((c) => c.id), ...w.extraNetworkHolders]);
    if (a === 'volume' && b === 'ls')
      return lines(w.volumes.map((v) => v.name));
    if (a === 'volume')
      return JSON.stringify({
        name: last,
        labels: {
          'com.docker.compose.project': PROJECT,
          'com.docker.compose.volume': last.slice(PROJECT.length + 1),
        },
      });
    if (a === 'network' && b === 'ls')
      return lines(w.network ? [`${NET_ID}|${NET}`] : []);
    if (a === 'network')
      return JSON.stringify({
        id: NET_ID,
        name: NET,
        labels: {
          'com.docker.compose.project': PROJECT,
          'com.docker.compose.network': 'observability',
        },
        containers: w.endpoints,
      });
    if (a === 'image') {
      const i = SERVICE_SPECS.findIndex((s) => s.image === last);
      return JSON.stringify({ id: imageId(i), user: '472' });
    }
    if (a === 'container')
      return JSON.stringify(present().find((c) => c.id === last));
    throw new Error(`unexpected ${text}`);
  };
  const io = {
    lstatSync: (path) => {
      if (w.missing.has(path)) throw new Error('ENOENT');
      return { isFile: () => true, isSymbolicLink: () => false };
    },
  };
  return { run, io, structure: () => ({ uid: 1000, gid: 1001 }) };
}

const custody = async (change = () => {}, command = 'inspect') => {
  const w = world();
  change(w);
  return { ...(await main([command, ...ARGS], deps(w))), calls: w.calls };
};

test('verified group yields full IDs in fixed order, read-only calls only', async () => {
  const r = await custody();
  assert.equal(r.err, '');
  assert.equal(
    r.out,
    `${SERVICE_SPECS.map((s, i) => `${s.service} ${idOf(i)} running none\n`).join('')}ok\n`,
  );
  for (const args of r.calls) {
    const verb = args[0] === 'context' ? args.slice(0, 2) : args.slice(2, 4);
    assert.match(
      verb.join(' '),
      /^(context inspect|ps -a|(container|volume|network|image) (ls|inspect))/,
    );
    assert.ok(args.includes('--format'));
    assert.ok(!args.join(' ').includes('.Config.Env'));
  }
  const inspected = r.calls.find(
    (args) => args[2] === 'container' && args[3] === 'inspect',
  );
  // `.State.Health` fails on a real member without a healthcheck; `index` tolerates the absent key.
  assert.ok(
    inspected[inspected.indexOf('--format') + 1].endsWith(
      '"health":{{if index .State "Health"}}{{json (index .State "Health").Status}}{{else}}null{{end}}}',
    ),
  );
});

test('absent group with retained stores is accepted; a partial one reports it', async () => {
  const absent = await custody((w) => {
    w.containers = [];
    w.volumes.forEach((v) => (v.holders = []));
    w.network = false;
  });
  assert.equal(
    absent.out,
    `${SERVICE_SPECS.map((s) => `${s.service} - absent none\n`).join('')}ok\n`,
  );
  const partial = await custody((w) => {
    w.containers[2] = null;
    w.volumes[1].holders = [];
    delete w.endpoints[idOf(2)];
    w.containers[0].status = 'exited';
  });
  assert.match(partial.out, /collector 1{64} exited none\n/);
  assert.match(partial.out, /loki - absent none\n/);
});

const refusals = {
  'swapped mount source': [
    'mount-source',
    (w) => {
      const [a, b] = w.containers[0].mounts;
      [a.Source, b.Source] = [b.Source, a.Source];
    },
  ],
  'extra mount': [
    'mounts',
    (w) => w.containers[2].mounts.push({ Destination: '/x' }),
  ],
  'writable bind': ['bind-mount', (w) => (w.containers[0].mounts[0].RW = true)],
  'missing mounted source': [
    'source-missing',
    (w) => w.missing.add(`${ROOT}/.offscreen-dev-runtime/observability/ca.crt`),
  ],
  'image reference': ['image-reference', (w) => (w.containers[1].image = 'x')],
  'image id': ['image-id', (w) => (w.containers[1].imageId = imageId(0))],
  'image user': ['container-user', (w) => (w.containers[2].user = 'root')],
  'collector user': ['container-user', (w) => (w.containers[0].user = '0:0')],
  'supplementary group': [
    'container-groups',
    (w) => (w.containers[4].groups = null),
  ],
  'private publication': [
    'port-mapping',
    (w) => (w.containers[1].ports = { '9090/tcp': [] }),
  ],
  'public publication': [
    'port-mapping',
    (w) => (w.containers[4].ports['3000/tcp'][0].HostIp = '0.0.0.0'),
  ],
  'extra volume holder': [
    'volume-holder',
    (w) => w.volumes[0].holders.push(FOREIGN),
  ],
  'holder of an absent member store': [
    'volume-holder',
    (w) => {
      w.containers[1] = null;
      w.volumes[0].holders = [FOREIGN];
    },
  ],
  'foreign network attachment': [
    'network-holder',
    (w) => w.extraNetworkHolders.push(FOREIGN),
  ],
  'foreign endpoint only in network inspect': [
    'network-holder',
    (w) => (w.endpoints[FOREIGN] = {}),
  ],
  'foreign endpoint with every member absent': [
    'network-holder',
    (w) => {
      w.containers = [];
      w.volumes.forEach((v) => (v.holders = []));
      w.endpoints = { [FOREIGN]: {} };
    },
  ],
  'foreign endpoint with one member absent': [
    'network-holder',
    (w) => {
      w.containers[2] = null;
      w.volumes[1].holders = [];
      w.endpoints = { [FOREIGN]: {} };
    },
  ],
  'missing endpoint map': ['docker-output', (w) => (w.endpoints = undefined)],
  'endpoint map that is a list': ['docker-output', (w) => (w.endpoints = [])],
  'endpoint map that is a string': ['docker-output', (w) => (w.endpoints = '')],
  'short endpoint key': ['docker-output', (w) => (w.endpoints = { abc: {} })],
  'uppercase endpoint key': [
    'docker-output',
    (w) => (w.endpoints = { ['F'.repeat(64)]: {} }),
  ],
  'missing volume': ['volume-missing', (w) => w.volumes.shift()],
  'missing network': ['network-missing', (w) => (w.network = false)],
  'network id': [
    'network-id',
    (w) => (w.containers[0].networks[NET].NetworkID = FOREIGN),
  ],
  'foreign checkout label': [
    'container-labels',
    (w) =>
      (w.containers[3].labels['com.docker.compose.project.working_dir'] = '/o'),
  ],
  'dead member': ['container-status', (w) => (w.containers[3].status = 'dead')],
  'remote engine': ['engine', (w) => (w.host = 'tcp://10.0.0.1:2375')],
  'failed listing is not absence': [
    'docker-command',
    (w) => (w.fail = 'ps -a'),
  ],
  'timed-out inspect': [
    'docker-command',
    (w) => (w.fail = 'container inspect'),
  ],
};

for (const [name, [code, change]] of Object.entries(refusals))
  test(`refuses: ${name}`, async () => {
    const r = await custody(change);
    assert.deepEqual([r.code, r.out, r.err], [1, '', `refuse ${code}\n`]);
  });

test('empty, null and live endpoint maps accept the selected holders', async () => {
  for (const endpoints of [{}, null]) {
    const stopped = await custody((w) => {
      w.containers.forEach((c) => (c.status = 'exited'));
      w.endpoints = endpoints;
    });
    assert.equal(stopped.code, 0, stopped.err);
  }
  const live = await custody();
  assert.equal(live.code, 0, live.err);
  const inspect = live.calls.find(
    (args) => args[2] === 'network' && args[3] === 'inspect',
  );
  assert.match(inspect.join(' '), /"containers":\{\{json \.Containers\}\}/);
});

test('only activate requires the sources of absent members', async () => {
  const change = (w) => {
    w.containers = [];
    w.volumes = [];
    w.network = false;
    w.missing.add(`${ROOT}/.offscreen-dev-runtime/observability/ca.crt`);
  };
  assert.equal((await custody(change)).code, 0);
  assert.equal(
    (await custody(change, 'activate')).err,
    'refuse source-missing\n',
  );
});

async function stub(handler, body) {
  const server = createServer(handler);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    return await body(server.address().port);
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
}

test('Grafana health needs 200 with database ok within bounds', async () => {
  const quick = { attemptMs: 200, totalMs: 300, pauseMs: 20 };
  const reply =
    (status, body, headers = {}) =>
    (_req, res) =>
      res.writeHead(status, headers).end(body);
  const ready = (handler) =>
    stub(handler, (port) => waitForGrafana(port, quick));
  const ok = '{"database":"ok"}';
  assert.equal(await ready(reply(200, ok)), true);
  assert.equal(await ready(reply(503, ok)), false);
  assert.equal(await ready(reply(302, ok, { location: '/x' })), false);
  assert.equal(await ready(reply(200, '{"database":"failing"}')), false);
  assert.equal(
    await ready(
      reply(200, `{"database":"ok","pad":"${'a'.repeat(17 * 1024)}"}`),
    ),
    false,
  );
  assert.equal(await ready(() => {}), false);
});
