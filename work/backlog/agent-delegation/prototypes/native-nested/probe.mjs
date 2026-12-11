// Design-only native replay + synthetic exact readback. Must run via run.sh.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';
import { Context } from '@temporalio/activity';
import { Client } from '@temporalio/client';
import {
  DefaultLogger,
  NativeConnection,
  Runtime,
  Worker,
  bundleWorkflowCode,
} from '@temporalio/worker';
import {
  assertDurableIsolation,
  startEphemeralTemporal,
} from '../durable/fixture-server.ts';
const require = createRequire(import.meta.url);
const cli = assertDurableIsolation();
for (const name of ['activity', 'client', 'testing', 'worker', 'workflow']) {
  assert.equal(require(`@temporalio/${name}/package.json`).version, '1.24.0');
}
const tasks = new Map();
const owner = () => {
  const i = Context.current().info;
  assert.ok(
    i.namespace &&
      i.workflowExecution?.workflowId &&
      i.workflowExecution?.runId,
    'missing native owner',
  );
  return {
    namespace: i.namespace,
    workflowId: i.workflowExecution.workflowId,
    runId: i.workflowExecution.runId,
  };
};
function lookup(taskId) {
  const t = tasks.get(taskId);
  assert.ok(t, 'missing admitted synthetic operation');
  assert.deepEqual(owner(), t.owner);
  return t;
}
const proposals = (toolName, input) => {
  const call = { toolCallId: 'c1', toolName, input };
  return {
    kind: 'proposals',
    calls: [call],
    responseMessages: [
      { role: 'assistant', content: [{ type: 'tool-call', ...call }] },
    ],
  };
};
const activities = {
  async open(taskId) {
    assert.ok(!tasks.has(taskId), 'duplicate open');
    tasks.set(taskId, {
      owner: owner(),
      requests: [],
      receipts: new Map(),
      reads: [],
      readbacks: [],
      closes: 0,
      unknown: false,
    });
  },
  async generate({ taskId, request, mode }) {
    const t = lookup(taskId);
    assert.ok(!t.unknown && t.closes === 0, 'send after hold/close');
    assert.ok(
      !t.requests.some((r) => r.logicalAttemptId === request.logicalAttemptId),
      'duplicate synthetic send',
    );
    t.requests.push(request);
    let observation;
    switch (request.stepId) {
      case 'parent:s1':
        observation = proposals('research_v1', {
          objective: 'Find the color.',
        });
        break;
      case 'parent:e0:child:s1':
        observation = proposals('read_doc_v1', { doc: 'lamp' });
        break;
      case 'parent:e0:child:s2':
        if (mode === 'unknown') {
          t.unknown = true;
          throw new Error('FIXTURE_POSSIBLE_SEND');
        }
        observation = {
          kind: 'answer',
          object: { finding: 'blue', ref: 'v7' },
          responseMessages: [],
        };
        break;
      case 'parent:s2':
        observation = {
          kind: 'answer',
          text: 'Use the blue lamp.',
          responseMessages: [],
        };
        break;
      default:
        throw new Error('UNEXPECTED_STEP');
    }
    t.receipts.set(request.logicalAttemptId, {
      request: JSON.stringify(request),
      observation,
    });
    // Simulated interruption AFTER exact receipt is recorded. This is not a network fault injection.
    if (mode === 'lost' && request.stepId === 'parent:e0:child:s2')
      throw new Error('FIXTURE_POST_RECEIPT_INTERRUPTION');
    return observation;
  },
  async readback({ taskId, request }) {
    const t = lookup(taskId);
    t.readbacks.push(request.logicalAttemptId);
    const receipt = t.receipts.get(request.logicalAttemptId);
    if (!receipt || receipt.request !== JSON.stringify(request)) return null;
    return receipt.observation;
  },
  async read(taskId, key) {
    const t = lookup(taskId);
    t.reads.push(key);
    return {
      kind: 'ok',
      output: { body: 'CHILD_ONLY_DISTRACTOR; the lamp is blue.', ref: 'v7' },
    };
  },
  async close(taskId) {
    const t = lookup(taskId);
    t.closes++;
    return t.unknown ? 'held' : 'closed';
  },
};
const eventsOf = (history) => history.events ?? [];
async function verify(handle, result, taskId, mode) {
  const t = tasks.get(taskId);
  assert.equal(result.runId, t.owner.runId);
  assert.equal(t.closes, 1);
  assert.deepEqual(t.reads, ['parent:e0:child:e0']);
  const expected = [
    'parent:s1',
    'parent:e0:child:s1',
    'parent:e0:child:s2',
    ...(mode === 'unknown' ? [] : ['parent:s2']),
  ];
  assert.deepEqual(
    t.requests.map((r) => r.stepId),
    expected,
  );
  assert.deepEqual(
    t.readbacks,
    mode === 'normal' ? [] : ['parent:e0:child:s2:a1'],
  );
  assert.equal(result.used, expected.length);
  assert.ok(
    !JSON.stringify(
      t.requests.filter((r) => r.stepId.includes(':child:')),
    ).includes('PARENT_PRIVATE_FIXTURE'),
  );
  assert.ok(
    !JSON.stringify(
      t.requests.filter((r) => r.stepId.startsWith('parent:s')),
    ).includes('CHILD_ONLY_DISTRACTOR'),
  );
  assert.ok(JSON.stringify(t.requests[2]).includes('CHILD_ONLY_DISTRACTOR'));
  if (mode !== 'unknown') {
    assert.equal(result.parent.code, 'ok');
    assert.equal(result.closed, 'closed');
    assert.deepEqual(result.parent.effects.knownEffectIds, ['parent:e0']);
    assert.ok(JSON.stringify(t.requests[3]).includes('"finding":"blue"'));
  } else {
    assert.equal(result.childCode, 'generation-unresolved');
    assert.equal(result.childCleanup, 'settled');
    assert.equal(result.parent.code, 'unknown-effect');
    assert.equal(result.closed, 'held');
    assert.deepEqual(result.parent.effects.unresolvedEffectRefs, [
      'recover:parent:e0',
    ]);
  }
  const events = eventsOf(await handle.fetchHistory());
  assert.ok(
    !events.some((e) => e.startChildWorkflowExecutionInitiatedEventAttributes),
  );
  assert.ok(
    !events.some((e) => e.workflowExecutionContinuedAsNewEventAttributes),
  );
  const scheduled = events
    .filter((e) => e.activityTaskScheduledEventAttributes)
    .map((e) => e.activityTaskScheduledEventAttributes.activityType.name);
  assert.deepEqual(scheduled, [
    'open',
    'generate',
    'generate',
    'read',
    'generate',
    ...(mode === 'normal' ? [] : ['readback']),
    ...(mode === 'unknown' ? [] : ['generate']),
    'close',
  ]);
  assert.ok(
    events
      .filter((e) => e.activityTaskStartedEventAttributes)
      .every((e) => e.activityTaskStartedEventAttributes.attempt === 1),
  );
  if (mode !== 'normal')
    assert.ok(events.some((e) => e.activityTaskFailedEventAttributes));
  if (mode === 'normal') {
    const identities = events
      .filter((e) => e.workflowTaskStartedEventAttributes)
      .map((e) => e.workflowTaskStartedEventAttributes.identity);
    assert.ok(
      identities.includes('delegation-A') &&
        identities.includes('delegation-B'),
      JSON.stringify(identities),
    );
  }
}
let server, connection;
Runtime.install({ logger: new DefaultLogger('WARN') });
try {
  server = await startEphemeralTemporal(cli);
  connection = await NativeConnection.connect({ address: server.address });
  const client = new Client({
    connection: server.env.connection,
    namespace: server.namespace,
  });
  const bundle = await bundleWorkflowCode({
    workflowsPath: path.join(import.meta.dirname, 'flow.ts'),
  });
  const taskQueue = `delegation-${randomUUID()}`;
  const makeWorker = (identity) =>
    Worker.create({
      connection,
      namespace: server.namespace,
      taskQueue,
      identity,
      workflowBundle: bundle,
      activities,
      maxConcurrentActivityTaskExecutions: 1,
    });
  const start = (taskId, mode) =>
    client.workflow.start('nestedProbe', {
      workflowId: taskId,
      taskQueue,
      args: [taskId, mode],
      workflowExecutionTimeout: '90 seconds',
    });
  const taskId = randomUUID();
  let handle, initialRun;
  const a = await makeWorker('delegation-A');
  await a.runUntil(async () => {
    handle = await start(taskId, 'normal');
    for (let i = 0; i < 100; i++) {
      const p = await handle.query('progress');
      if (p.paused) {
        initialRun = p.runId;
        return;
      }
      await sleep(100);
    }
    throw new Error('CHILD_BOUNDARY_NOT_REACHED');
  });
  assert.equal(tasks.get(taskId).requests.length, 2);
  const b = await makeWorker('delegation-B');
  await b.runUntil(async () => {
    await handle.signal('resume');
    const result = await handle.result();
    assert.equal(result.runId, initialRun);
    await verify(handle, result, taskId, 'normal');
    console.log(
      'PASS native same-Run worker replacement after completed child read; no duplicate send or transcript leak',
    );
    for (const mode of ['lost', 'unknown']) {
      const id = randomUUID();
      const h = await start(id, mode);
      await verify(h, await h.result(), id, mode);
      console.log(
        mode === 'lost'
          ? 'PASS exact synthetic post-receipt readback; no resend'
          : 'PASS missing receipt retains synthetic hold; no parent final send',
      );
    }
  });
  console.log(
    'DELEGATION NATIVE DISCRIMINATOR 3/3 PASS (synthetic ownership, no actual money/provider/private data)',
  );
} finally {
  try {
    await connection?.close();
  } finally {
    await server?.teardown();
  }
}
