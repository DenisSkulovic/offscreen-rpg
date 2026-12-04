// Synthetic CAP stress catalog: a base attachment with 1 always-visible tool and an environment
// attachment with 10 groups of 10 read tools (101 admitted tools), plus 10 unadmitted negatives.
import { z } from 'zod';
import { bindLocalTool } from '../../../dist/tools/local-tool.js';

const input = z.strictObject({ key: z.string().min(1).max(32) });
const output = z.strictObject({ tool: z.string(), key: z.string() });

export function readTool(name, description = `Synthetic read ${name}.`, counters) {
  return bindLocalTool(
    { name, description, kind: 'read', inputSchema: input, outputSchema: output },
    async ({ key }) => {
      if (counters) counters[name] = (counters[name] ?? 0) + 1;
      return { tool: name, key };
    },
  );
}

const pad = (n) => String(n).padStart(2, '0');
export const groupId = (g) => `group_${pad(g)}`;
export const groupToolName = (g, t) => `cat_g${pad(g)}_t${pad(t)}_v1`;

export const BASE_REF = { id: 'base-read', version: '1.0.0' };
export const ENV_REF = { id: 'catalog-env', version: '1.0.0' };

/** Returns [baseContribution, environmentContribution] ready for assembleAgent. */
export function createCatalogContributions(counters) {
  const base = {
    ref: BASE_REF,
    tools: [{ binding: readTool('catalog_ping_v1', 'Synthetic base ping.', counters), version: '1.0.0' }],
  };
  const tools = [];
  const groups = [];
  for (let g = 1; g <= 10; g += 1) {
    const toolNames = [];
    for (let t = 1; t <= 10; t += 1) {
      const name = groupToolName(g, t);
      tools.push({ binding: readTool(name, `Synthetic read ${g}/${t}.`, counters), version: '1.0.0' });
      toolNames.push(name);
    }
    groups.push({ id: groupId(g), label: `Group ${g}`, toolNames });
  }
  return [base, { ref: ENV_REF, tools, groups, skills: [{ id: 'catalog-skill', version: '1.0.0', digest: 'a'.repeat(64) }] }];
}

export function createCatalogDefinition(overrides = {}) {
  return {
    ref: { id: 'catalog-agent', version: '1.0.0' },
    attachments: [BASE_REF, ENV_REF],
    modelPolicy: { id: 'policy-fixture', version: '1' },
    limits: { maxSteps: 8, maxToolCalls: 16 },
    terminal: 'text',
    ...overrides,
  };
}

export const createCatalogInput = (counters, definitionOverrides, task = { taskId: 'task-1' }) => ({
  definition: createCatalogDefinition(definitionOverrides),
  admittedTask: task,
  contributions: createCatalogContributions(counters),
});

/** Ten tools of a group that is never contributed: negatives for allowlist narrowing. */
export const unadmittedToolNames = () => Array.from({ length: 10 }, (_, t) => groupToolName(11, t + 1));
