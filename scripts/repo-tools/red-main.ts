// Tells that `main` is red (docs/system/engineering-environment.md, "What CI runs"): opens an issue
// for a red run of a workflow on `main`, or comments on the one that is still open.
//
// Usage, in the workflow red-main.yml, with GH_TOKEN and GITHUB_REPOSITORY:
//   node scripts/repo-tools/red-main.ts "$GITHUB_EVENT_PATH"
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { z } from 'zod';
import { findOpenIssue, read, writeIssue } from './issue-report.ts';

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
/**
 * Whether a finished run says that `main` is broken. GitHub also calls a run cancelled whose job was
 * stopped at its time limit; one that a newer push replaced has no jobs.
 */
export function isRed(run: Run, failed: readonly string[]): boolean {
  return (
    // The branch of a fork can be called main too.
    run.event === 'push' &&
    run.head_branch === 'main' &&
    run.conclusion !== 'success' &&
    (run.conclusion !== 'cancelled' || failed.length > 0)
  );
}

/** The text of the issue; `ran` are the jobs that ran on the pull request, if there was one. */
export function describeRun(
  run: Run,
  failed: readonly string[],
  ran: readonly string[] | undefined,
): string {
  const jobs = failed.map((job) =>
    ran === undefined || ran.includes(job)
      ? `- **${job}**`
      : `- **${job}**: the pull request had not run it. Either one of its inputs is not declared, or a test failed by chance: read its log.`,
  );
  return [
    `[${run.name}](${run.html_url}) is red on \`main\` at ${run.head_sha}.`,
    '',
    ...(jobs.length > 0 ? jobs : ['No job reported a failure; see the run.']),
  ].join('\n');
}

/** The issue that is opened for a red run; its title finds it again while it is open. */
export function describeIssue(run: Run, body: string) {
  return {
    title: `${run.name}: main is green again`,
    type: 'Bug',
    labels: ['platform'],
    body,
  };
}

/** The jobs that ran on the pull request that brought the commit, if one did. */
function readPullRequestJobs(sha: string): string[] | undefined {
  const [pullRequest] = read(shasSchema, `commits/${sha}/pulls`);
  return (
    pullRequest &&
    read(
      checksSchema,
      `commits/${pullRequest.head.sha}/check-runs?per_page=100`,
    )
      .check_runs.filter(({ conclusion }) => conclusion !== 'skipped')
      .map(({ name }) => name)
  );
}

function tell(eventPath: string): void {
  const { workflow_run: run } = eventSchema.parse(
    JSON.parse(readFileSync(eventPath, 'utf8')),
  );
  const failed = read(
    jobsSchema,
    `actions/runs/${String(run.id)}/jobs?per_page=100`,
  )
    .jobs.filter(
      ({ conclusion }) => !['success', 'skipped'].includes(conclusion ?? ''),
    )
    .map(({ name }) => name);
  if (!isRed(run, failed)) {
    return;
  }
  const issue = describeIssue(
    run,
    describeRun(run, failed, readPullRequestJobs(run.head_sha)),
  );
  writeIssue(issue, findOpenIssue(issue)?.number);
}

if (import.meta.main) {
  tell(z.string().parse(process.argv[2]));
}
