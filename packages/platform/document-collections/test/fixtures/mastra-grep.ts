import {
  createWorkspaceTools,
  Workspace,
  WORKSPACE_TOOLS,
} from '@mastra/core/workspace';
import type { WorkspaceFilesystem } from '@mastra/core/workspace';
import { must } from './must.js';

/** What a grep of one body found: each matching line, and each line shown around one. */
export interface Seen {
  readonly matches: ReadonlyMap<
    number,
    { readonly column: number; readonly text: string }
  >;
  readonly context: ReadonlyMap<number, string>;
}

/** Runs the real grep tool of Mastra on a workspace whose one file is the body. */
export async function mastraGrep(
  body: string,
  options: {
    readonly pattern: string;
    readonly caseSensitive: boolean;
    readonly contextLines: number;
  },
): Promise<Seen> {
  const workspace = new Workspace({ filesystem: makeOneFile(body) });
  const tools = await createWorkspaceTools(workspace);
  const tool: unknown = tools[WORKSPACE_TOOLS.FILESYSTEM.GREP];
  const output = await execute(tool, options, workspace);
  return parseOutput(output);
}

/** The same view of a body's matching lines as `mastraGrep` gives of its own. */
export function seenIn(
  matches: readonly {
    readonly line: number;
    readonly column: number;
    readonly text: string;
    readonly before?: readonly string[];
    readonly after?: readonly string[];
  }[],
): Seen {
  const context = new Map(
    matches.flatMap(({ line, before = [], after = [] }) => [
      ...before.map((text, i) => [line - before.length + i, text] as const),
      ...after.map((text, i) => [line + 1 + i, text] as const),
    ]),
  );
  // Mastra prints as context only the neighbours that do not match themselves.
  for (const { line } of matches) {
    context.delete(line);
  }
  return {
    matches: new Map(
      matches.map(({ line, column, text }) => [line, { column, text }]),
    ),
    context,
  };
}

/** The tool registry is untyped: a tool is an object whose `execute(input, context)` answers. */
async function execute(
  tool: unknown,
  input: Readonly<Record<string, unknown>>,
  workspace: Workspace,
): Promise<string> {
  const run: unknown =
    typeof tool === 'object' && tool !== null
      ? Reflect.get(tool, 'execute')
      : undefined;
  if (typeof run !== 'function') {
    throw new Error('Mastra has no grep tool');
  }
  const output: unknown = await Reflect.apply(run, tool, [
    input,
    { workspace },
  ]);
  if (typeof output !== 'string') {
    throw new Error('The grep tool of Mastra answered no text');
  }
  return output;
}

function parseOutput(output: string): Seen {
  const matches = new Map<number, { column: number; text: string }>();
  const context = new Map<number, string>();
  for (const row of output.split('\n').slice(2)) {
    const match = /^(?:\.\/)?a\.txt:(\d+):(\d+): (.*)$/s.exec(row);
    const neighbour = /^(?:\.\/)?a\.txt:(\d+)- (.*)$/s.exec(row);
    if (match !== null) {
      matches.set(Number(match[1]), {
        column: Number(match[2]) - 1,
        text: must(match[3]),
      });
    } else if (neighbour !== null) {
      context.set(Number(neighbour[1]), must(neighbour[2]));
    }
  }
  return { matches, context };
}

/** A workspace that holds the one file `/a.txt`, in memory. */
function makeOneFile(body: string): WorkspaceFilesystem {
  const unused = (): Promise<never> =>
    Promise.reject(new Error('not used by grep'));
  const at = new Date(0);
  return {
    id: 'memory',
    name: 'memory',
    provider: 'memory',
    status: 'ready',
    readOnly: true,
    readFile: () => Promise.resolve(body),
    readdir: () => Promise.resolve([{ name: 'a.txt', type: 'file' }]),
    exists: () => Promise.resolve(true),
    stat: (path) =>
      Promise.resolve({
        name: path,
        path,
        type: path.endsWith('.txt') ? 'file' : 'directory',
        size: body.length,
        createdAt: at,
        modifiedAt: at,
      }),
    writeFile: unused,
    appendFile: unused,
    deleteFile: unused,
    copyFile: unused,
    moveFile: unused,
    mkdir: unused,
    rmdir: unused,
  };
}
