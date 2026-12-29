import { z } from 'zod';

/** How PostgreSQL ran one statement. */
export interface QueryPlan {
  readonly statement: string;
  readonly reads: readonly TableRead[];
  readonly sorts: boolean;
  /** Blocks of the shared buffers that the statement touched. */
  readonly pages: number;
  /** PostgreSQL's whole answer, for the message of a failed assertion. */
  readonly text: string;
}

/** One time the plan reads a table. `rows` holds those it then dropped as well. */
interface TableRead {
  readonly table: string;
  /** Null where the table is read without an index; several are joined by `+`. */
  readonly index: string | null;
  readonly rows: number;
}

interface PlanNode {
  readonly 'Node Type': string;
  readonly 'Relation Name'?: string | undefined;
  readonly 'Index Name'?: string | undefined;
  readonly 'Actual Rows': number;
  readonly 'Actual Loops': number;
  readonly 'Rows Removed by Filter'?: number | undefined;
  readonly 'Rows Removed by Index Recheck'?: number | undefined;
  readonly 'Shared Hit Blocks'?: number | undefined;
  readonly 'Shared Read Blocks'?: number | undefined;
  readonly Plans?: readonly PlanNode[] | undefined;
}

const nodeSchema: z.ZodType<PlanNode> = z.looseObject({
  'Node Type': z.string(),
  'Relation Name': z.string().optional(),
  'Index Name': z.string().optional(),
  'Actual Rows': z.number(),
  'Actual Loops': z.number(),
  'Rows Removed by Filter': z.number().optional(),
  'Rows Removed by Index Recheck': z.number().optional(),
  'Shared Hit Blocks': z.number().optional(),
  'Shared Read Blocks': z.number().optional(),
  Plans: z.lazy(() => z.array(nodeSchema)).optional(),
});

/** The row that `EXPLAIN (FORMAT JSON)` returns. */
const explainedSchema = z.object({
  'QUERY PLAN': z.tuple([z.looseObject({ Plan: nodeSchema })]),
});

/** What Drizzle and the services send to open and end a transaction; PostgreSQL plans none of it. */
export function isTransactionControl(statement: string): boolean {
  return /^\s*(begin|commit|rollback|savepoint|release|set)\b/i.test(statement);
}

export function toQueryPlan(statement: string, row: unknown): QueryPlan {
  const answer = explainedSchema.parse(row)['QUERY PLAN'];
  const root = answer[0].Plan;
  const nodes = listNodes(root);
  return {
    statement,
    reads: nodes.flatMap(toTableReads),
    sorts: nodes.some((node) => node['Node Type'].includes('Sort')),
    pages: (root['Shared Hit Blocks'] ?? 0) + (root['Shared Read Blocks'] ?? 0),
    text: JSON.stringify(answer, null, 1),
  };
}

/** The node and every node below it, in the order of the plan. */
function listNodes(node: PlanNode): readonly PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(listNodes)];
}

/** Empty for a node that reads no table; `ModifyTable` names the table it writes to. */
function toTableReads(node: PlanNode): TableRead[] {
  const table = node['Relation Name'];
  if (table === undefined || node['Node Type'] === 'ModifyTable') {
    return [];
  }
  // A bitmap scan names its indexes on the nodes below it.
  const indexes = listNodes(node).flatMap((below) => below['Index Name'] ?? []);
  const perLoop =
    node['Actual Rows'] +
    (node['Rows Removed by Filter'] ?? 0) +
    (node['Rows Removed by Index Recheck'] ?? 0);
  return [
    {
      table,
      index: indexes.length === 0 ? null : indexes.join('+'),
      // PostgreSQL gives the rows as an average over the loops.
      rows: Math.round(perLoop * node['Actual Loops']),
    },
  ];
}
