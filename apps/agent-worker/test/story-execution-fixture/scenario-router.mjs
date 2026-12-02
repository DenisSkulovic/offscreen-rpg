// D06 E1 SQL scenario lifecycle router (D6 M01). Test-only, node builtins only. ONE composition per suite is built over a
// single stable controller facade (`router.facade`); each fixed scenario runs inside its own AsyncLocalStorage cell that
// owns its own fault controller, absolute deadline and borrower set. Routing is by the cell an invocation was STARTED in
// (the async context), never by whichever scenario happens to be current: a stale continuation of a finished scenario
// keeps resolving to its own closed cell and is refused, and an invocation outside every cell is refused (or, for the
// unknown-operation database pass-through, left unscoped). Every database transaction and scoped operation promise is
// registered as a borrower of its cell, so sibling work left pending after a Promise.all rejection stays visible: a
// fault-controller drain alone is never evidence that database borrowers settled.
import { AsyncLocalStorage } from 'node:async_hooks';

export class ScenarioRefusal extends Error {
  constructor(code) {
    super(code);
    this.name = 'ScenarioRefusal';
    this.code = code;
  }
}
const refuse = (code) => {
  throw new ScenarioRefusal(code);
};

/** Register `p` in `set` until it settles (either way); the caller still receives `p` itself. */
function register(set, p) {
  const t = Promise.resolve(p).then(
    () => undefined,
    () => undefined,
  );
  set.add(t);
  void t.then(() => set.delete(t));
  return p;
}

async function settleSet(set) {
  while (set.size > 0) await Promise.all([...set]);
}

export function createScenarioRouter() {
  const storage = new AsyncLocalStorage();
  const cells = [];
  const outside = new Set(); // borrowers started with no scenario cell (setup, diagnostics)

  const existing = (what) => {
    const cell = storage.getStore();
    if (cell === undefined) return refuse(`${what}:no-scenario-cell`);
    return cell;
  };
  const open = (what) => {
    const cell = existing(what);
    if (cell.state !== 'open') refuse(`${what}:cell-${cell.state}`);
    return cell;
  };

  const facade = Object.freeze({
    arm: (spec) => open('arm').controller.arm(spec),
    beforeTx: (policyName, scope) =>
      existing('beforeTx').controller.beforeTx(policyName, scope),
    afterCommit: (policyName, scope) =>
      existing('afterCommit').controller.afterCommit(policyName, scope),
    afterSceneInsert: (event) =>
      existing('afterSceneInsert').controller.afterSceneInsert(event),
    beforeActivity: (info) =>
      existing('beforeActivity').controller.beforeActivity(info),
    afterActivity: (info) =>
      existing('afterActivity').controller.afterActivity(info),
    observeBound: (snapshot, budgetMs, observe) =>
      existing('observeBound').controller.observeBound(
        snapshot,
        budgetMs,
        observe,
      ),
    afterAcceptedStart: (snapshot, observation) =>
      existing('afterAcceptedStart').controller.afterAcceptedStart(
        snapshot,
        observation,
      ),
    withScenarioOperation(scope, fn) {
      const cell = open('withScenarioOperation');
      if (scope?.scenarioId !== cell.scenarioId) refuse('scenario-mismatch');
      return register(
        cell.borrowers,
        cell.controller.withScenarioOperation(scope, fn),
      );
    },
    assertConsumed: () =>
      existing('assertConsumed').controller.assertConsumed(),
    /** Latch every scenario's controller (composition close, failure): releases barriers, refuses new work. */
    abort() {
      for (const cell of cells) {
        if (cell.state === 'open') cell.state = 'closing';
        cell.controller.abort();
      }
    },
    /** Controller drains AND every tracked database/operation borrower of every cell. */
    async drain() {
      for (const cell of cells) await cell.controller.drain();
      for (const cell of cells) await settleSet(cell.borrowers);
      await settleSet(outside);
    },
    /**
     * Composition-internal. A database transaction through the wrapped composition belongs to a scenario: with no cell
     * it is refused, never passed through (setup keeps its own separately owned raw database access).
     */
    currentScope() {
      const cell = storage.getStore();
      if (cell === undefined) return refuse('transaction:no-scenario-cell');
      if (cell.state !== 'open') refuse(`transaction:cell-${cell.state}`);
      return cell.controller.currentScope();
    },
    /** Re-check admission immediately before an actual borrow, e.g. after an awaited barrier. */
    assertAdmitted: (what) => void open(what),
    nextOrdinal() {
      const cell = storage.getStore();
      return cell === undefined ? null : cell.controller.nextOrdinal();
    },
    /** Composition-internal: the scenario identity of THIS invocation's own cell (sqlActivityFor). */
    currentScenarioId: () => open('scenario-id').scenarioId,
    /**
     * Explicit cell entry for callbacks that do NOT inherit a scenario's async context (SDK Activity callbacks run on
     * the Worker's own context). The cell is named by the caller from trusted evidence (the owned-Run inventory entry
     * of the Activity's exact Workflow/Run), never from a mutable "current scenario". A retired, closed or unknown
     * cell refuses; the whole callback promise is tracked as a borrower of that cell.
     */
    runInCell(scenarioId, fn) {
      const cell = cells.find((c) => c.scenarioId === scenarioId);
      if (cell === undefined) return refuse('cell-entry:unknown-cell');
      if (cell.state !== 'open') return refuse(`cell-entry:cell-${cell.state}`);
      return register(
        cell.borrowers,
        Promise.resolve().then(() => storage.run(cell, fn)),
      );
    },
    /** Composition-internal: register an actual transaction/operation promise with its own cell. */
    track(p) {
      const cell = storage.getStore();
      return register(cell === undefined ? outside : cell.borrowers, p);
    },
  });

  /** Open one scenario cell around an already-created fault controller. */
  function openCell({ scenarioId, controller, deadlineMs }) {
    if (typeof scenarioId !== 'string' || scenarioId === '')
      throw new TypeError('scenarioId required');
    if (cells.some((c) => c.scenarioId === scenarioId))
      refuse('scenario-id-reused');
    if (cells.some((c) => c.state === 'open')) refuse('cell-still-open');
    const cell = {
      scenarioId,
      controller,
      deadlineMs,
      state: 'open',
      borrowers: new Set(),
      verified: false,
    };
    cells.push(cell);
    return Object.freeze({
      scenarioId,
      controller,
      deadlineMs,
      get state() {
        return cell.state;
      },
      get verified() {
        return cell.verified;
      },
      get borrowers() {
        return cell.borrowers.size;
      },
      /** Run `fn` inside this cell's async context: everything it starts routes back to this cell. */
      run: (fn) => storage.run(cell, fn),
      /** Pending-borrower wait; bound it from outside (this never times out on its own). */
      settleBorrowers: () => settleSet(cell.borrowers),
      /** The scenario succeeded and its arms were consumed: stop admitting work, keep in-flight work visible. */
      retire() {
        controller.assertConsumed();
        cell.state = 'closing';
        cell.verified = true;
      },
      /** Failure or timeout: latch, release barriers, refuse new work. In-flight borrowers stay tracked. */
      fail() {
        if (cell.state !== 'closed') cell.state = 'closing';
        controller.abort();
      },
      /** After borrowers settled: latch the controller for good and refuse everything. */
      async close() {
        cell.state = 'closed';
        controller.abort();
        await controller.drain();
      },
    });
  }

  return Object.freeze({
    facade,
    openCell,
    cells: () => cells.map((c) => c.scenarioId),
    openCount: () => cells.filter((c) => c.state === 'open').length,
    unsettledBorrowers: () =>
      cells.reduce((n, c) => n + c.borrowers.size, 0) + outside.size,
  });
}
