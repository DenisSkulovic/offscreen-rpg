// A role of a case's own, as the host takes one: its source takes units until the case ends it.
import type {
  RoleDefinition,
  RoleLog,
  WorkSource,
} from '../../src/host/worker-host.types.js';

interface Given {
  readonly drainMs?: number | undefined;
  /** What composing the role does. */
  readonly compose?: (log: RoleLog) => void;
  /** What opening its source does. */
  readonly open?: () => void;
}

/** What happens to it is recorded among `events`, each under the role's name. */
export function fakeRole(name: string, events: string[], given: Given = {}) {
  let state = 'INITIALIZED';
  let ready = true;
  let drain: () => void = () => undefined;
  let crash: (error: Error) => void = () => undefined;
  const record = (event: string) => {
    events.push(`${name} ${event}`);
  };
  const source: WorkSource = {
    takeUnits: () => {
      state = 'RUNNING';
      return new Promise<void>((resolve, reject) => {
        drain = resolve;
        crash = reject;
      });
    },
    shutdown: () => {
      state = 'STOPPING';
      record('shutdown requested');
    },
    state: () => state,
    isServing: () => Promise.resolve(true),
    recordDrain: () => {
      record('drain recorded');
    },
    close: () => {
      record('source closed');
      return Promise.resolve();
    },
  };
  const definition: RoleDefinition = {
    name,
    drainMs: given.drainMs ?? 1234,
    messages: new Map([[`${name} news`, 'info']]),
    traceScopes: [`${name}.scope`],
    sourcePart: 'temporal worker',
    compose: (reports) => {
      given.compose?.(reports.log);
      return Promise.resolve({
        openSource: () =>
          new Promise((resolve) => {
            given.open?.();
            resolve(source);
          }),
        start: () => Promise.resolve(),
        checkReady: () => {
          if (!ready) {
            throw new Error('secret-unreachable');
          }
        },
        close: () => {
          record('role closed');
          return Promise.resolve();
        },
      });
    },
  };
  return {
    definition,
    /** Its dependency is reachable again, or no longer. */
    setReady: (next: boolean) => {
      ready = next;
    },
    drained: () => {
      state = 'STOPPED';
      drain();
    },
    fail: () => {
      state = 'FAILED';
      crash(new Error('secret-failure'));
    },
  };
}
