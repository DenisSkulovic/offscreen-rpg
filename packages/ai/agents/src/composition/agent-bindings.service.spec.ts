// Specification of which tools a composed agent exposes and invokes (AGT-43).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import { ctx } from '../../test/fixtures/invocation.js';
import { LocalTool } from '../tools/local.tool.js';
import { InvocationSettlementService } from '../tools/invocation-settlement.service.js';
import { AgentBindingsService } from './agent-bindings.service.js';

const settlement = new InvocationSettlementService();
function agent(names: readonly string[]) {
  const ran: string[] = [];
  const bindings = new AgentBindingsService(
    new Map(
      names.map((name) => [
        name,
        new LocalTool(
          {
            name,
            description: `Read ${name}.`,
            kind: 'read',
            inputSchema: z.strictObject({ key: z.string() }),
            outputSchema: z.strictObject({ key: z.string() }),
          },
          ({ key }) => {
            ran.push(name);
            return Promise.resolve({ key });
          },
          settlement,
        ),
      ]),
    ),
  );
  return { bindings, ran };
}

test('AGT-43 AGT-125 the bindings give schema-only definitions for exactly the requested names', () => {
  const { bindings } = agent(['ping', 'other']);
  assert.deepEqual(bindings.names, ['ping', 'other']);
  const tools = bindings.toolsFor(['ping']);
  assert.deepEqual(Object.keys(tools), ['ping']);
  assert.equal(tools.ping?.execute, undefined);
  assert.ok(Object.isFrozen(tools.ping));
  assert.deepEqual(bindings.toolsFor([]), {});
});

test('AGT-126 AGT-127 a name not composed gives no definition and runs nothing, also an inherited name', async () => {
  const { bindings, ran } = agent(['ping']);
  for (const name of [
    'cat_g01_t01_v1',
    'constructor',
    'toString',
    '__proto__',
  ]) {
    assert.throws(() => bindings.toolsFor([name]), /not admitted/);
    assert.throws(() => bindings.toolsFor(['ping', name]), /not admitted/);
    const refused = await bindings.invoke(name, { key: 'k' }, ctx());
    assert.deepEqual(refused, {
      outcome: { kind: 'recoverable', code: 'unknown-tool' },
      disposition: { kind: 'known-no-effect' },
    });
  }
  assert.deepEqual(ran, []);
  const result = await bindings.invoke('ping', { key: 'a' }, ctx());
  assert.deepEqual(result.outcome, { kind: 'ok', output: { key: 'a' } });
  assert.deepEqual(ran, ['ping']);
});
