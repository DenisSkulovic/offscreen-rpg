// Synthetic read-only research tools: read_record_v1, search_records_v1.
import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
} from '../../../dist/tools/local-tool.js';

const idSchema = z.string().regex(/^[a-z0-9_-]{1,48}$/);
const NOT_AVAILABLE = 'not-available';

/** scope: { active: boolean, visibleIds: Set<string> } is the trusted, per-call-rechecked actor scope. */
export function createResearchTools(scope, records) {
  const counters = { reads: 0, searches: 0 };
  const visible = (id) =>
    scope.active && scope.visibleIds.has(id) && records.has(id);

  const read = bindLocalTool(
    {
      name: 'read_record_v1',
      description: 'Read one record from the actor collection.',
      kind: 'read',
      inputSchema: z.strictObject({ id: idSchema }),
      outputSchema: z.strictObject({
        id: idSchema,
        title: z.string().max(96),
        excerpt: z.string().max(512),
      }),
    },
    async ({ id }) => {
      counters.reads += 1;
      if (!scope.active)
        throw new LocalToolRefusal('denied', 'authorization-revoked');
      // Absent and unauthorized objects produce the identical shape.
      if (!visible(id))
        throw new LocalToolRefusal('recoverable', NOT_AVAILABLE);
      const { title, excerpt } = records.get(id);
      return { id, title, excerpt };
    },
  );

  const search = bindLocalTool(
    {
      name: 'search_records_v1',
      description: 'Search visible record titles.',
      kind: 'read',
      inputSchema: z.strictObject({
        query: z.string().min(1).max(128),
        limit: z.number().int().min(1).max(5),
      }),
      outputSchema: z.strictObject({
        hits: z
          .array(z.strictObject({ id: idSchema, title: z.string().max(96) }))
          .max(5),
      }),
    },
    async ({ query, limit }) => {
      counters.searches += 1;
      if (!scope.active)
        throw new LocalToolRefusal('denied', 'authorization-revoked');
      const hits = [];
      for (const [id, record] of records) {
        if (hits.length >= limit) break; // limit applied before materialization
        if (visible(id) && record.title.includes(query))
          hits.push({ id, title: record.title });
      }
      return { hits };
    },
  );

  return { bindings: [read, search], counters };
}
