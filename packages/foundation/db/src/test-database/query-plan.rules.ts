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

const BITMAP_NODES = new Set(['BitmapAnd', 'BitmapOr', 'Bitmap Index Scan']);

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

/**
 * The settings under which `auto_explain` sends each plan to the session that ran the statement:
 * the run itself with its figures, also of the statements a foreign key or a function runs.
 */
export const PLAN_SETTINGS: Readonly<Record<string, string>> = {
  session_preload_libraries: 'auto_explain',
  'auto_explain.log_min_duration': '0',
  'auto_explain.log_analyze': 'on',
  'auto_explain.log_buffers': 'on',
  'auto_explain.log_timing': 'off',
  'auto_explain.log_format': 'json',
  'auto_explain.log_level': 'notice',
  'auto_explain.log_nested_statements': 'on',
};

/** What `auto_explain` writes as JSON. */
const explainedSchema = z.looseObject({
  'Query Text': z.string(),
  Plan: nodeSchema,
});

/** The plan in a notice of the server; none where the notice is of something else. */
export function toQueryPlan(notice: string): QueryPlan | undefined {
  // `auto_explain` puts the duration before the JSON.
  const json = /\bplan:\n(\{.*)$/s.exec(notice)?.[1];
  if (json === undefined) {
    return undefined;
  }
  const answer = explainedSchema.parse(JSON.parse(json));
  const root = answer.Plan;
  const nodes = listNodes(root);
  return {
    statement: answer['Query Text'],
    reads: nodes.flatMap(toTableReads),
    sorts: nodes.some((node) => node['Node Type'].includes('Sort')),
    pages: (root['Shared Hit Blocks'] ?? 0) + (root['Shared Read Blocks'] ?? 0),
    text: json,
  };
}

/** The node and every node below it, in the order of the plan. */
function listNodes(node: PlanNode): readonly PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(listNodes)];
}

/**
 * The index a node reads through is its own. Only a bitmap scan names its indexes below itself; any
 * other node below it, such as a subplan, reads for itself.
 */
function listIndexes(node: PlanNode): readonly string[] {
  if (node['Node Type'] !== 'Bitmap Heap Scan') {
    return node['Index Name'] === undefined ? [] : [node['Index Name']];
  }
  return (node.Plans ?? [])
    .filter((below) => BITMAP_NODES.has(below['Node Type']))
    .flatMap(listNodes)
    .flatMap((below) => below['Index Name'] ?? []);
}

/** Empty for a node that reads no table; `ModifyTable` names the table it writes to. */
function toTableReads(node: PlanNode): TableRead[] {
  const table = node['Relation Name'];
  if (table === undefined || node['Node Type'] === 'ModifyTable') {
    return [];
  }
  const indexes = listIndexes(node);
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
