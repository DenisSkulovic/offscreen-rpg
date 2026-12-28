// Tells that `main` is red (docs/system/engineering-environment.md, "What CI runs"): opens an issue
// for a red run of a workflow on `main`, or comments on the one that is still open.
//
// Usage, in the workflow red-main.yml, with GH_TOKEN and GITHUB_REPOSITORY:
//   node scripts/repo-tools/red-main.ts "$GITHUB_EVENT_PATH"
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { z } from 'zod';

const runSchema = z.object({
  name: z.string(),
  event: z.string(),
  head_branch: z.string().nullable(),
  head_sha: z.string(),
  conclusion: z.string().nullable(),
  html_url: z.string(),
});
type Run = z.infer<typeof runSchema>;
const eventSchema = z.object({
  workflow_run: runSchema.extend({ id: z.number() }),
});
const jobsSchema = z.object({
  jobs: z.array(
    z.object({ name: z.string(), conclusion: z.string().nullable() }),
  ),
});
const shasSchema = z.array(z.object({ head: z.object({ sha: z.string() }) }));
const checksSchema = z.object({
  check_runs: z.array(
    z.object({ name: z.string(), conclusion: z.string().nullable() }),
  ),
});
const issuesSchema = z.array(
  z.object({ number: z.number(), title: z.string() }),
);

const RED = ['failure', 'timed_out', 'startup_failure'];

/** Whether a finished run says that `main` is broken; a cancelled one only while nothing is newer. */
export function isRed(run: Run, newest: string): boolean {
  return (
    // The branch of a fork can be called main too.
    run.event === 'push' &&
    run.head_branch === 'main' &&
    (RED.includes(run.conclusion ?? '') ||
      (run.conclusion === 'cancelled' && run.head_sha === newest))
  );
}

/** The text of the issue; `ran` are the jobs that succeeded on the pull request, if there was one. */
export function describeRun(
  run: Run,
  failed: readonly string[],
  ran: readonly string[] | undefined,
): string {
  const jobs = failed.map((job) =>
    ran === undefined || ran.includes(job)
      ? `- **${job}**`
      : `- **${job}**: the pull request had not run it, so one of its inputs is probably not declared.`,
  );
  return [
    `[${run.name}](${run.html_url}) is red on \`main\` at ${run.head_sha}.`,
    '',
    ...(jobs.length > 0 ? jobs : ['No job reported a failure; see the run.']),
  ].join('\n');
}

const gh = (...args: string[]): string =>
  execFileSync('gh', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
const read = <T>(schema: z.ZodType<T>, path: string): T =>
  schema.parse(
    JSON.parse(
      gh('api', `repos/${String(process.env.GITHUB_REPOSITORY)}/${path}`),
    ),
  );

/** The jobs that succeeded on the pull request that brought the commit, if one did. */
function readPullRequestJobs(sha: string): string[] | undefined {
  const [pullRequest] = read(shasSchema, `commits/${sha}/pulls`);
  return (
    pullRequest &&
    read(
      checksSchema,
      `commits/${pullRequest.head.sha}/check-runs?per_page=100`,
    )
      .check_runs.filter(({ conclusion }) => conclusion === 'success')
      .map(({ name }) => name)
  );
}

function tell(eventPath: string): void {
  const { workflow_run: run } = eventSchema.parse(
    JSON.parse(readFileSync(eventPath, 'utf8')),
  );
  const newest = read(z.object({ sha: z.string() }), 'commits/main').sha;
  if (!isRed(run, newest)) {
    return;
  }
  const failed = read(
    jobsSchema,
    `actions/runs/${String(run.id)}/jobs?per_page=100`,
  )
    .jobs.filter(
      ({ conclusion }) => !['success', 'skipped'].includes(conclusion ?? ''),
    )
    .map(({ name }) => name);
  const body = describeRun(run, failed, readPullRequestJobs(run.head_sha));
  const title = `${run.name}: main is green again`;
  const open = read(
    issuesSchema,
    'issues?state=open&labels=bug,platform&per_page=100',
  ).find((issue) => issue.title === title);
  if (open) {
    gh('issue', 'comment', String(open.number), '--body', body);
    return;
  }
  gh(
    'issue',
    'create',
    '--title',
    title,
    '--label',
    'bug',
    '--label',
    'platform',
    '--body',
    body,
  );
}

if (import.meta.main) {
  tell(z.string().parse(process.argv[2]));
}
