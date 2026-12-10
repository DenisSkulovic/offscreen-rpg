// Synthetic CAP stress catalog: one ping tool followed by 100 grouped read tools (101 composed
// tools), plus 10 never-composed negatives.
import { z } from 'zod';
import { bindLocalTool } from '../../../dist/composition/index.js';

const input = z.strictObject({ key: z.string().min(1).max(32) });
const output = z.strictObject({ tool: z.string(), key: z.string() });

export function readTool(
  name,
  description = `Synthetic read ${name}.`,
  counters,
) {
  return bindLocalTool(
    {
      name,
      description,
      kind: 'read',
      inputSchema: input,
      outputSchema: output,
    },
    async ({ key }) => {
      if (counters) counters[name] = (counters[name] ?? 0) + 1;
      return { tool: name, key };
    },
  );
}

const pad = (n) => String(n).padStart(2, '0');
export const groupToolName = (g, t) => `cat_g${pad(g)}_t${pad(t)}_v1`;

/** The 101 versioned catalog tools in declared order: the ping tool, then ten groups of ten. */
export function createCatalogTools(counters) {
  const tools = [
    {
      binding: readTool('catalog_ping_v1', 'Synthetic base ping.', counters),
      version: '1.0.0',
    },
  ];
  for (let g = 1; g <= 10; g += 1) {
    for (let t = 1; t <= 10; t += 1) {
      const name = groupToolName(g, t);
      tools.push({
        binding: readTool(name, `Synthetic read ${g}/${t}.`, counters),
        version: '1.0.0',
      });
    }
  }
  return tools;
}

/** A composeAgent input over the catalog; `overrides` replaces terminal, limits or allowedTools. */
export const createCatalogInput = (counters, overrides = {}) => ({
  tools: createCatalogTools(counters),
  terminal: 'text',
  limits: { maxSteps: 8, maxToolCalls: 16 },
  ...overrides,
});

/** Ten tools of a group that is never composed: negatives for allowlist narrowing. */
export const unadmittedToolNames = () =>
  Array.from({ length: 10 }, (_, t) => groupToolName(11, t + 1));
