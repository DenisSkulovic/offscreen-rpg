// Synthetic CAP stress catalog: one ping tool followed by 100 grouped read tools (101 composed
// tools).
import { z } from 'zod';
import {
  bindLocalTool,
  type ComposeInput,
  type VersionedTool,
} from '../../../dist/src/composition/index.js';

const input = z.strictObject({ key: z.string().min(1).max(32) });
const output = z.strictObject({ tool: z.string(), key: z.string() });

const readTool = (name: string, description: string) =>
  bindLocalTool(
    {
      name,
      description,
      kind: 'read',
      inputSchema: input,
      outputSchema: output,
    },
    ({ key }) => Promise.resolve({ tool: name, key }),
  );

const pad = (n: number) => String(n).padStart(2, '0');
export const groupToolName = (g: number, t: number) =>
  `cat_g${pad(g)}_t${pad(t)}_v1`;

/** The 101 versioned catalog tools in declared order: the ping tool, then ten groups of ten. */
function createCatalogTools() {
  const tools: VersionedTool[] = [
    {
      binding: readTool('catalog_ping_v1', 'Synthetic base ping.'),
      version: '1.0.0',
    },
  ];
  for (let g = 1; g <= 10; g += 1) {
    for (let t = 1; t <= 10; t += 1) {
      tools.push({
        binding: readTool(
          groupToolName(g, t),
          `Synthetic read ${String(g)}/${String(t)}.`,
        ),
        version: '1.0.0',
      });
    }
  }
  return tools;
}

/** A composeAgent input over the catalog. */
export const createCatalogInput = (): ComposeInput => ({
  tools: createCatalogTools(),
  terminal: 'text',
  limits: { maxSteps: 8, maxToolCalls: 16 },
});
