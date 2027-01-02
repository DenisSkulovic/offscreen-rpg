// Tells of a new advisory against the production dependencies (docs/system/engineering-environment.md,
// "What CI runs"): opens an issue that names it, or comments on the open one what it does not name yet.
//
// Usage, in the workflow advisories.yml, with GH_TOKEN and GITHUB_REPOSITORY:
//   node scripts/repo-tools/advisories.ts
import { spawnSync } from 'node:child_process';
import { z } from 'zod';
import { findOpenIssue, readAll, writeIssue } from './issue-report.ts';

// Every value goes into the issue, so none may hold what ends its code span (the link stands outside
// one) or mentions a person. A value that is refused here fails the run.
const advisorySchema = z.object({
  // A name of the lockfile; old ones of npm may hold `!'()*`.
  module_name: z.string().regex(/^(?:@[\w.~-]+\/)?[\w.~!'()*-]+$/u),
  severity: z.enum(['info', 'low', 'moderate', 'high', 'critical']),
  // As the registry sent it; empty when it sent none.
  url: z.string().regex(/^(?:https:\/\/[\w./?#=&%+:~-]+)?$/u),
  // pnpm works it out itself, as `>=x`, or leaves it out.
  patched_versions: z
    .string()
    .regex(/^>=[\w.+-]+$/u)
    .optional(),
});
type Advisory = z.infer<typeof advisorySchema>;
// `pnpm audit` leaves out of `advisories` those with a recorded reason (pnpm-workspace.yaml).
const auditSchema = z.object({
  advisories: z.record(z.string(), advisorySchema),
});

const ISSUE = {
  title: 'Production dependencies: no advisory is without a recorded reason',
  type: 'Bug',
  labels: ['platform'],
};
const BOT = 'github-actions[bot]';
const commentsSchema = z.array(
  z.object({
    body: z.string(),
    user: z.object({ login: z.string() }),
  }),
);

/** The advisories of what `pnpm audit --json` printed; throws when that is no report. */
export function readAdvisories(output: string): Advisory[] {
  try {
    return Object.values(auditSchema.parse(JSON.parse(output)).advisories);
  } catch (error) {
    throw new Error(
      `pnpm audit gave no report that can be read:\n${output.slice(0, 1000)}`,
      { cause: error },
    );
  }
}

/** The text that names the advisories which `told` does not name yet, if there are any. */
export function describeNew(
  advisories: readonly Advisory[],
  told = '',
): string | undefined {
  const lines = advisories.flatMap((advisory) => {
    // The link and the package name an advisory; its severity and fix may change later.
    const name = `- ${advisory.url || 'an advisory without a link'} in \`${advisory.module_name}\`:`;
    const fix = advisory.patched_versions;
    return told.includes(name)
      ? []
      : `${name} ${advisory.severity}, ${fix === undefined ? 'no fixed version named' : `fixed in \`${fix}\``}`;
  });
  return lines.length === 0
    ? undefined
    : [
        '`pnpm audit --prod` lists these without a recorded reason:',
        '',
        ...lines,
        '',
        'Raise the dependency, or record under `auditConfig` in `pnpm-workspace.yaml` why it does not reach the product.',
      ].join('\n');
}

function audit(): Advisory[] {
  // pnpm exits with 1 when it lists an advisory and also when it fails: only the output tells which.
  const { stdout, error } = spawnSync('pnpm', ['audit', '--prod', '--json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (error) {
    throw error;
  }
  return readAdvisories(stdout);
}

/** What the open issue says: its text and the report's own comments, not what others wrote. */
function readTold(number: number, body: string | null): string {
  const comments = readAll(
    commentsSchema,
    `issues/${String(number)}/comments?per_page=100`,
  ).filter(({ user }) => user.login === BOT);
  return [body, ...comments.map((comment) => comment.body)].join('\n');
}

function tell(): void {
  const advisories = audit();
  if (advisories.length === 0) {
    return;
  }
  // Only the report's own issue: anyone can open one with the same title.
  const open = findOpenIssue(ISSUE, `&creator=${encodeURIComponent(BOT)}`);
  const body = describeNew(
    advisories,
    open && readTold(open.number, open.body),
  );
  if (body !== undefined) {
    writeIssue({ ...ISSUE, body }, open?.number);
  }
}

if (import.meta.main) {
  tell();
}
