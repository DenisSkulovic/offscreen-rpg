import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  prepareFreshTemporalPersistence,
  verifyDatabase,
  verifyExistingTemporalPersistence,
} from '../temporal-persistence/prepare.mjs';

const context = 'kind-offscreen-release';
const namespace = 'lab-postgres';
const roleType = 'databaserole.postgresql.cnpg.io';
const databaseType = 'database.postgresql.cnpg.io';

// ACL rows per store are modelled explicitly; REVOKE updates them.
function fixture({
  collision = false,
  publicConnect = false,
  failSchema = false,
} = {}) {
  const calls = [];
  const acl = { temporal: ['PUBLIC'], temporal_visibility: ['PUBLIC'] };
  const resources = new Map();
  let revision = 100;
  const put = (type, body) => {
    resources.set(type + '/' + body.metadata.name, body);
  };
  const namespaceBody = (name) => ({
    metadata: {
      name,
      uid: name + '-uid',
      labels: { 'offscreen.rpg/lab': 'disposable' },
    },
  });
  put('namespace', namespaceBody('offscreen-release-system'));
  put('namespace', namespaceBody(namespace));
  put('cluster.postgresql.cnpg.io', {
    metadata: {
      name: 'lab-pg',
      namespace,
      uid: 'pg-uid',
    },
    spec: {
      instances: 1,
      imageName: 'ghcr.io/cloudnative-pg/postgresql:18.7-system-trixie',
      bootstrap: { initdb: { database: 'lab', owner: 'lab' } },
    },
    status: {
      instances: 1,
      readyInstances: 1,
      phase: 'Cluster in healthy state',
      conditions: [{ type: 'Ready', status: 'True' }],
      currentPrimary: 'lab-pg-2',
    },
  });
  put('pod', {
    metadata: {
      name: 'lab-pg-2',
      namespace,
      labels: {
        'cnpg.io/cluster': 'lab-pg',
        'cnpg.io/instanceRole': 'primary',
      },
    },
  });
  if (collision)
    put('secret', { metadata: { name: 'temporal-db', namespace } });
  const ok = (body = '') => ({
    ok: true,
    status: 0,
    stdout: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const reconcile = (body) => {
    if (body.kind !== 'Secret') {
      body.status = {
        applied: true,
        observedGeneration: body.metadata.generation,
      };
      if (body.kind === 'DatabaseRole' && body.spec.login) {
        body.status.secretResourceVersion =
          resources.get('secret/temporal-db').metadata.resourceVersion;
      }
    }
    return body;
  };

  const run = (command, args, options = {}) => {
    calls.push({ command, args, options });
    if (command === 'kind') return ok('offscreen-release\n');
    assert.equal(args[1], context);
    if (args.includes('config')) {
      return ok({
        contexts: [{ name: context, context: { cluster: context } }],
        clusters: [
          { name: context, cluster: { server: 'https://127.0.0.1:6443' } },
        ],
      });
    }
    const verb = args.find((arg) =>
      ['get', 'create', 'patch', 'exec'].includes(arg),
    );
    const tail = args
      .slice(args.indexOf(verb) + 1)
      .filter((arg, index, all) => arg !== '-n' && all[index - 1] !== '-n');
    if (verb === 'get') {
      const [type, name] = tail;
      if (name === '-o') {
        return ok({
          items: [...resources.entries()]
            .filter(([key]) => key.startsWith(type + '/'))
            .map(([, value]) => value),
        });
      }
      return ok(resources.get(type + '/' + name) ?? '');
    }
    if (verb === 'create') {
      const body = JSON.parse(options.input);
      const type =
        body.kind === 'Secret'
          ? 'secret'
          : body.kind === 'DatabaseRole'
            ? roleType
            : databaseType;
      body.metadata.uid = body.kind + '-' + body.metadata.name;
      body.metadata.generation = 1;
      body.metadata.resourceVersion = String(revision++);
      if (body.kind === 'Secret') {
        body.data = Object.fromEntries(
          Object.entries(body.stringData).map(([key, value]) => [
            key,
            Buffer.from(value).toString('base64'),
          ]),
        );
        delete body.stringData;
      }
      put(type, reconcile(body));
      return ok(body);
    }
    if (verb === 'patch') {
      const [type, name] = tail;
      const body = resources.get(type + '/' + name);
      const patch = JSON.parse(args[args.indexOf('-p') + 1]);
      assert.equal(
        patch.metadata.resourceVersion,
        body.metadata.resourceVersion,
      );
      Object.assign(body.spec, patch.spec);
      body.metadata.resourceVersion = String(revision++);
      body.metadata.generation++;
      return ok(reconcile(body));
    }
    if (verb === 'exec') {
      assert.ok(args.includes('lab-pg-2'));
      const statement = args.at(-1);
      const store =
        /datname = '(temporal(?:_visibility)?)'|DATABASE "(temporal(?:_visibility)?)"/.exec(
          statement,
        );
      const name = store?.[1] ?? store?.[2];
      if (statement.includes('a.grantee = 0'))
        return ok(publicConnect ? 'f' : 't');
      if (statement.startsWith('REVOKE')) {
        acl[name] = acl[name].filter((entry) => entry !== 'PUBLIC');
        return ok('REVOKE');
      }
      if (statement.includes('a.grantee <> d.datdba')) {
        return ok(acl[name].length === 0 ? 't' : 'f');
      }
      if (failSchema && statement.includes('has_schema_privilege'))
        return ok('f');
      return ok('t');
    }
    throw new Error('unexpected mocked command');
  };
  return { run, calls, acl };
}

function mutations(calls) {
  return calls.filter(
    ({ args }) =>
      args.includes('create') ||
      args.includes('patch') ||
      args.at(-1)?.startsWith('REVOKE'),
  );
}

test('wrong context is rejected without invoking commands', () => {
  const { run, calls } = fixture();
  assert.throws(
    () =>
      prepareFreshTemporalPersistence(
        'release',
        { confirmContext: 'wrong' },
        { run },
      ),
    /confirmation/,
  );
  assert.equal(calls.length, 0);
});

test('existing credential refuses without mutation', () => {
  const { run, calls } = fixture({ collision: true });
  assert.throws(
    () =>
      prepareFreshTemporalPersistence(
        'release',
        { confirmContext: context },
        { run },
      ),
    /already exists/,
  );
  assert.equal(mutations(calls).length, 0);
});

test('PUBLIC CONNECT refuses before creating any credentials', () => {
  const { run, calls } = fixture({ publicConnect: true });
  assert.throws(
    () =>
      prepareFreshTemporalPersistence(
        'release',
        { confirmContext: context },
        { run },
      ),
    /PUBLIC CONNECT/,
  );
  assert.equal(mutations(calls).length, 0);
});

test('fresh preparation orders closed stores and ACLs before login; credentials only via stdin', () => {
  const { run, calls } = fixture();
  const result = prepareFreshTemporalPersistence(
    'release',
    { confirmContext: context },
    { run },
  );
  assert.deepEqual(result, {
    namespace,
    secretName: 'temporal-db',
    secretVersion: '100',
    monitoring: 'not-applicable',
  });
  const writes = mutations(calls);
  const creates = writes
    .filter(({ args }) => args.includes('create'))
    .map(({ options }) => JSON.parse(options.input));
  assert.equal(creates.length, 4);
  assert.equal(creates[1].spec.login, false);
  assert.ok(
    creates.slice(2).every((body) => body.spec.allowConnections === false),
  );
  const password = creates[0].stringData.password;
  assert.ok(
    calls.every(({ args }) => !args.some((arg) => arg.includes(password))),
  );
  assert.equal(
    calls.filter(({ options }) => options.input === password + '\n').length,
    2,
  );
  const finalWrite = writes.at(-1);
  assert.equal(
    JSON.parse(finalWrite.args[finalWrite.args.indexOf('-p') + 1]).spec.login,
    true,
  );
  assert.equal(
    writes.filter(({ args }) => args.at(-1)?.startsWith('REVOKE')).length,
    2,
  );
  assert.ok(calls.every(({ args }) => !args.includes('delete')));
});

test('failed schema verification preserves resources and never enables login', () => {
  const { run, calls } = fixture({ failSchema: true });
  assert.throws(
    () =>
      prepareFreshTemporalPersistence(
        'release',
        { confirmContext: context },
        { run },
      ),
    /empty owner-writable/,
  );
  assert.ok(
    !calls.some(
      ({ args }) => args.includes('patch') && args.includes(roleType),
    ),
  );
  assert.ok(calls.every(({ args }) => !args.includes('delete')));
});

test('existing-store verifier admits owner-only and refuses any other grant', () => {
  const { run, acl } = fixture();
  prepareFreshTemporalPersistence(
    'release',
    { confirmContext: context },
    { run },
  );
  assert.deepEqual(verifyExistingTemporalPersistence('release', { run }), {
    ok: true,
  });
  for (const entry of ['PUBLIC', 'unrelated']) {
    acl.temporal = [entry];
    assert.equal(
      verifyExistingTemporalPersistence('release', { run }).ok,
      false,
      entry,
    );
  }
});

test('ACL predicate is owner-only and unknown profiles are refused', () => {
  const seen = [];
  const access = {
    sql: (statement) => {
      seen.push(statement);
      return 't';
    },
  };
  verifyDatabase(access, 'temporal', true, 'release');
  assert.match(seen[0], /WHERE a\.grantee <> d\.datdba\s*\)/);
  assert.throws(
    () => verifyDatabase(access, 'temporal', true, 'staging'),
    /unknown Temporal/,
  );
});
