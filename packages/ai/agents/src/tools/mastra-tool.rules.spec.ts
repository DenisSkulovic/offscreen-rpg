// Specification of the shape the bindings rely on in a Mastra tool (AGT-58, AGT-59).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { isMastraTool } from './mastra-tool.rules.js';

test('AGT-58 AGT-59 a tool is one with an object input schema and something to execute', () => {
  const execute = () => Promise.resolve();
  const inputSchema = z.object({});
  assert.equal(isMastraTool({ inputSchema, execute }), true);
  const bad: unknown[] = [
    null,
    undefined,
    'tool',
    {},
    { execute },
    { inputSchema: null, execute },
    { inputSchema: z.string(), execute },
    { inputSchema: { shape: {} }, execute },
    { inputSchema },
    { inputSchema, execute: true },
  ];
  for (const value of bad) {
    assert.equal(isMastraTool(value), false);
  }
});
