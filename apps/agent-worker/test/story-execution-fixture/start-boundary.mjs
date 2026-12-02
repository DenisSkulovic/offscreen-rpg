// D06 N02 (CONSTRUCTION 5.3): the ACTUAL SDK start boundary for relay-created Runs. Test-only; nothing here is
// imported by the production entrypoint or changes transport semantics. The qualification composition wraps the
// connection owner handed to the production native transport: `connect()` returns a Client whose `workflow.start`
// is intercepted. The exact reservation snapshot rides in a trusted process-local AsyncLocalStorage scope set by the
// composition around `transport.submit`; a start with no scope is refused before any SDK call.
import { AsyncLocalStorage } from 'node:async_hooks';
import { Buffer } from 'node:buffer';

/** Process-local scope carrying the exact reservation snapshot of the transport call in flight. */
export function createInvocationScope() {
  const als = new AsyncLocalStorage();
  return Object.freeze({
    run: (snapshot, fn) => als.run(Object.freeze({ snapshot }), fn),
    current: () => als.getStore() ?? null,
  });
}

const isDuplicate = (error) =>
  error?.name === 'WorkflowExecutionAlreadyStartedError';

/**
 * @param owner      the real ClientConnectionOwner (only `connect` is wrapped)
 * @param inventory  the suite-owned shared inventory
 * @param scope      createInvocationScope()
 * @param isOpen     () => boolean, false once the no-new-work latch is set
 * @param recheck    () => void, rechecks admission (throws when it no longer holds)
 * @param scenarioId () => string
 * @param namespace  {id, name} admitted exclusive namespace
 * @param encode     canonical start-argument encoding (default JSON of the tuple)
 */
export function wrapOwnerWithStartBoundary({
  owner,
  inventory,
  scope,
  isOpen,
  recheck,
  scenarioId,
  namespace,
  encode = (tuple) => Buffer.from(JSON.stringify(tuple), 'utf8'),
}) {
  async function guardedStart(realStart, type, options) {
    const store = scope.current();
    if (store === null)
      throw new Error('start-boundary: no trusted invocation scope');
    const snap = store.snapshot;
    // 1. admission and the no-new-work latch, immediately before the start
    if (!isOpen() || inventory.latched)
      throw new Error('start-boundary: no new work (latched)');
    recheck();
    // 2. the ACTUAL descriptor and canonical argument bytes against the ORIGINAL reservation snapshot
    const route = snap?.route;
    const bytes = snap?.start?.bytes;
    if (
      !Array.isArray(route) ||
      route[0] !== namespace.id ||
      route[1] !== namespace.name ||
      type !== route[3] ||
      options?.workflowId !== route[2] ||
      options?.taskQueue !== route[4] ||
      !Array.isArray(options?.args) ||
      options.args.length !== 1 ||
      !Array.isArray(options.args[0]) ||
      !(bytes instanceof Uint8Array) ||
      Buffer.compare(encode(options.args[0]), Buffer.from(bytes)) !== 0 ||
      typeof snap.reservationId !== 'string'
    )
      throw new Error(
        'start-boundary: actual start does not match the reservation snapshot',
      );
    // 3. durable intent BEFORE the SDK call (a journal failure throws: zero starts); bytes retained privately
    const entry = inventory.recordIntent(
      {
        scenarioId: scenarioId(),
        kind: 'relay',
        operationId: snap.scope.operationId,
        namespaceId: route[0],
        workflowId: route[2],
        type: route[3],
        queue: route[4],
        bundleSha: route[5],
        reservationId: snap.reservationId,
      },
      { startBytes: bytes },
    );
    // 4. the actual start, tracked until real settlement; the accepted Run ID is retained before the caller sees it
    const actual = inventory.track(
      Promise.resolve().then(() => realStart(type, options)),
    );
    try {
      const handle = await actual;
      const runId = handle?.firstExecutionRunId;
      if (typeof runId === 'string') inventory.settle(entry, 'accepted', runId);
      else inventory.settle(entry, 'unknown');
      return handle;
    } catch (error) {
      // A rejection after the send is NOT proof of absence: only a duplicate is distinguishable.
      inventory.settle(entry, isDuplicate(error) ? 'duplicate' : 'unknown');
      throw error;
    }
  }

  function wrapClient(client) {
    const workflow = new Proxy(client.workflow, {
      get(target, prop) {
        if (prop === 'start')
          return (type, options) =>
            guardedStart((t, o) => target.start(t, o), type, options);
        const v = Reflect.get(target, prop, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    return new Proxy(client, {
      get(target, prop) {
        if (prop === 'workflow') return workflow;
        const v = Reflect.get(target, prop, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
  }

  return new Proxy(owner, {
    get(target, prop) {
      if (prop === 'connect')
        return async () => wrapClient(await target.connect());
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
