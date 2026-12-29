import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ScopeService } from './scope.service.ts';

const USAGE = '@offscreen/usage#test:integration';
const BILLING = '@offscreen/billing#test:integration';
const task = (taskId: string, hash: string) => ({
  taskId,
  task: 'test:integration',
  command: 'vitest',
  hash,
});

/** The service with a checkout whose base has other inputs for Usage alone. */
function create({
  changed = 'packages/commerce/usage/src/index.ts\n',
  base = [task(USAGE, 'old'), task(BILLING, 'same')],
}: {
  changed?: string;
  base?: ReturnType<typeof task>[] | Error;
} = {}) {
  let isBase = false;
  const asked: string[] = [];
  const service = new ScopeService(
    {
      readTasks: (suites) => {
        asked.push(...suites);
        if (!isBase) {
          return [task(USAGE, 'new'), task(BILLING, 'same')];
        }
        if (base instanceof Error) {
          throw base;
        }
        return base;
      },
    },
    {
      readChangedFiles: () => changed,
      checkOutBase: () => {
        isBase = true;
      },
    },
  );
  return { service, asked, wasBaseRead: () => isBase };
}

test('CIS-1 only the suites that differ from the base are reached', () => {
  const { reached, all, jobs } = create().service.decide(false);
  assert.deepEqual(reached, [USAGE]);
  assert.equal(all, 2);
  assert.deepEqual(
    jobs.integration.map(({ filters }) => filters),
    ['--filter=@offscreen/usage'],
  );
});

test('CIS-2 --all reaches every suite and leaves the base alone', () => {
  const { service, wasBaseRead } = create();
  assert.deepEqual(service.decide(true).reached, [USAGE, BILLING]);
  assert.equal(wasBaseRead(), false);
});

test('CIS-2 a change of what decides reaches every suite and leaves the base alone', () => {
  const { service, wasBaseRead } = create({ changed: 'turbo.json\n' });
  assert.deepEqual(service.decide(false).reached, [USAGE, BILLING]);
  assert.equal(wasBaseRead(), false);
});

test('CIS-3 a base that cannot be read reaches every suite and says why', () => {
  const reason = new Error('no plan');
  const decision = create({ base: reason }).service.decide(false);
  assert.deepEqual(decision.reached, [USAGE, BILLING]);
  assert.equal(decision.fallback, reason);
});

test.each(['readChangedFiles', 'checkOutBase'] as const)(
  'CIS-3 every suite is reached when %s fails',
  (failing) => {
    const reason = new Error('no parent');
    const git = {
      readChangedFiles: () => '',
      checkOutBase: () => undefined,
      [failing]: () => {
        throw reason;
      },
    };
    const service = new ScopeService(
      { readTasks: () => [task(USAGE, 'new')] },
      git,
    );
    const { reached, fallback } = service.decide(false);
    assert.deepEqual(reached, [USAGE]);
    assert.equal(fallback, reason);
  },
);

test('CIS-3 a revision that cannot be read fails', () => {
  const service = new ScopeService(
    {
      readTasks: () => {
        throw new Error('no plan');
      },
    },
    { readChangedFiles: () => '', checkOutBase: () => undefined },
  );
  assert.throws(() => service.decide(false), /no plan/u);
});

test('CIS-6 the answer is one line for each output of the job', () => {
  assert.deepEqual(create().service.decide(false).lines, [
    'integration=[{"units":"documents, commerce and models","filters":"--filter=@offscreen/usage","browser":false}]',
    'infrastructure=false',
    'tools=false',
    'components=false',
    'journeys=[]',
  ]);
});
