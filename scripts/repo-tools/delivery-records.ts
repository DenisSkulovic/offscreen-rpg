// Reads from GitHub, and from Claude Code's own file, what delivery.ts measures. Changes nothing.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';

const OWNER = 'DenisSkulovic';
const REPOSITORY = 'offscreen-rpg';
// GitHub answers a search with no more than this.
const LIMIT = 1000;
const time = z.coerce.date();

export interface Period {
  since: Date;
  until: Date;
}
const range = ({ since, until }: Period): string =>
  `${since.toISOString()}..${until.toISOString()}`;

const execute = promisify(execFile);
async function gh(...args: string[]): Promise<unknown> {
  const { stdout } = await execute('gh', args, { maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(stdout);
}

async function list<Shape extends z.ZodRawShape>(
  item: z.ZodObject<Shape>,
  ...args: string[]
): Promise<z.infer<z.ZodObject<Shape>>[]> {
  const fields = Object.keys(item.shape).join(',');
  const found = z
    .array(item)
    .parse(await gh(...args, '--json', fields, '--limit', String(LIMIT)));
  if (found.length === LIMIT) {
    throw new Error(
      `GitHub gives at most ${String(LIMIT)} entries of "gh ${args.join(' ')}". Ask for a shorter period.`,
    );
  }
  return found;
}

const pullRequestSchema = z
  .object({
    body: z.string(),
    headRefName: z.string(),
    isDraft: z.boolean(),
    createdAt: time,
    mergedAt: time.nullable(),
    closingIssuesReferences: z.object({
      nodes: z.array(z.object({ number: z.number() })),
    }),
    timelineItems: z.object({ nodes: z.array(z.object({ createdAt: time })) }),
  })
  .transform(({ closingIssuesReferences, timelineItems, ...pullRequest }) => ({
    ...pullRequest,
    closes: closingIssuesReferences.nodes.map(({ number }) => number),
    // One that was never a draft was ready when it was opened.
    readyAt: timelineItems.nodes[0]?.createdAt ?? pullRequest.createdAt,
  }));
export type PullRequest = z.infer<typeof pullRequestSchema>;

const pullRequestPagesSchema = z.array(
  z.object({
    data: z.object({
      search: z.object({
        issueCount: z.number(),
        nodes: z.array(pullRequestSchema),
      }),
    }),
  }),
);
const PULL_REQUESTS = `query($search: String!, $endCursor: String) {
  search(query: $search, type: ISSUE, first: 100, after: $endCursor) {
    issueCount pageInfo { hasNextPage endCursor } nodes { ... on PullRequest {
      body headRefName isDraft createdAt mergedAt
      closingIssuesReferences(first: 20) { nodes { number } }
      timelineItems(last: 1, itemTypes: [READY_FOR_REVIEW_EVENT]) { nodes {
        ... on ReadyForReviewEvent { createdAt }
      } }
    } }
  }
}`;

/** The pull requests that a search finds, each with when it was last marked ready. */
async function readPullRequests(which: string): Promise<PullRequest[]> {
  const search = `repo:${OWNER}/${REPOSITORY} is:pr ${which}`;
  const pages = pullRequestPagesSchema.parse(
    await gh(
      ...[
        'api',
        'graphql',
        '--paginate',
        '--slurp',
        '-f',
        `query=${PULL_REQUESTS}`,
      ],
      ...['-f', `search=${search}`],
    ),
  );
  const found = pages.flatMap((page) => page.data.search.nodes);
  if (found.length !== pages[0]?.data.search.issueCount) {
    throw new Error(
      `GitHub gave ${String(found.length)} of the pull requests, not all. Ask for a shorter period.`,
    );
  }
  return found;
}
/** Those merged since then, also after the period ends. */
export const readMergedSince = ({ since }: Period): Promise<PullRequest[]> =>
  readPullRequests(`merged:>=${since.toISOString()}`);
export const readOpen = (): Promise<PullRequest[]> =>
  readPullRequests('is:open');

const runSchema = z.object({
  workflowName: z.string(),
  conclusion: z.string(),
  headBranch: z.string(),
  headSha: z.string(),
  createdAt: time,
});
export type Run = z.infer<typeof runSchema>;
export const CODE_CHECKS = 'Code checks';
const WORKFLOWS = [CODE_CHECKS, 'Structure gate', 'Documentation checks'];

/** The runs of the checks on pull requests, the oldest first. */
export async function readRuns(period: Period): Promise<Run[]> {
  const runs = await Promise.all(
    WORKFLOWS.map((workflow) =>
      list(
        runSchema,
        ...['run', 'list', '--workflow', workflow, '--event', 'pull_request'],
        ...['--created', range(period)],
      ),
    ),
  );
  return runs
    .flat()
    .toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

const mainRunSchema = z.object({
  workflowName: z.string(),
  conclusion: z.string(),
  createdAt: time,
  updatedAt: time,
});
export type MainRun = z.infer<typeof mainRunSchema>;

/** The runs of the checks on `main`, from a day earlier, so that a `main` already red is seen. */
export async function readMainRuns({
  since,
  until,
}: Period): Promise<MainRun[]> {
  const period = { since: new Date(since.getTime() - 24 * 3_600_000), until };
  const runs = await Promise.all(
    WORKFLOWS.map((workflow) =>
      list(
        mainRunSchema,
        ...['run', 'list', '--workflow', workflow, '--branch', 'main'],
        ...['--event', 'push', '--created', range(period)],
      ),
    ),
  );
  return runs.flat();
}

const boardSchema = z
  .object({
    nodes: z.array(
      z.object({
        priority: z.object({ name: z.string() }).nullable(),
        status: z.object({ name: z.string() }).nullable(),
        value: z.object({ name: z.enum(['1', '2', '3']) }).nullable(),
      }),
    ),
  })
  .transform(({ nodes }) => ({
    priority: nodes[0]?.priority?.name,
    status: nodes[0]?.status?.name,
    value: nodes[0]?.value?.name,
  }));
const issueSchema = z
  .object({
    number: z.number(),
    title: z.string(),
    state: z.string(),
    stateReason: z.string().nullable(),
    createdAt: time,
    closedAt: time.nullable(),
    projectItems: boardSchema,
    parent: z.object({ projectItems: boardSchema }).nullable(),
    labels: z.object({ nodes: z.array(z.object({ name: z.string() })) }),
    subIssues: z.object({ totalCount: z.number() }),
    blockedBy: z.object({ nodes: z.array(z.object({ state: z.string() })) }),
  })
  .transform(
    ({ projectItems, parent, labels, subIssues, blockedBy, ...issue }) => ({
      ...issue,
      status: projectItems.status,
      value:
        projectItems.value === undefined ? null : Number(projectItems.value),
      isPart: parent !== null,
      // A part of an epic has the priority of its epic.
      priority: projectItems.priority ?? parent?.projectItems.priority,
      labels: labels.nodes.map(({ name }) => name),
      parts: subIssues.totalCount,
      isBlocked: blockedBy.nodes.some(({ state }) => state === 'OPEN'),
    }),
  );
export type Issue = z.infer<typeof issueSchema>;
export const isImportant = ({ priority }: Issue): boolean =>
  priority === 'P0' || priority === 'P1';

const issuePagesSchema = z.array(
  z.object({
    data: z.object({
      repository: z.object({
        issues: z.object({ nodes: z.array(issueSchema) }),
      }),
    }),
  }),
);
const BOARD = `projectItems(first: 1) { nodes {
  priority: fieldValueByName(name: "Priority") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
  status: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
  value: fieldValueByName(name: "Value") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
} }`;
const ISSUES = `query($endCursor: String) { repository(owner: "${OWNER}", name: "${REPOSITORY}") {
  issues(first: 100, after: $endCursor) { pageInfo { hasNextPage endCursor } nodes {
    number title state stateReason createdAt closedAt ${BOARD}
    parent { ${BOARD} }
    labels(first: 10) { nodes { name } }
    subIssues { totalCount }
    blockedBy(first: 20) { nodes { state } }
  } }
} }`;

export async function readIssues(): Promise<Issue[]> {
  const pages = await gh(
    ...['api', 'graphql', '--paginate', '--slurp', '-f', `query=${ISSUES}`],
  );
  return issuePagesSchema
    .parse(pages)
    .flatMap((page) => page.data.repository.issues.nodes);
}

const usageSchema = z.object({
  cachedUsageUtilization: z.object({
    fetchedAtMs: z.number(),
    utilization: z.object({
      seven_day: z.object({ utilization: z.number(), resets_at: time }),
    }),
  }),
});

/**
 * The weekly allowance as Claude Code last saw it. The file is its own and undocumented, so the
 * answer can be missing.
 */
export function readAllowance() {
  try {
    const file: unknown = JSON.parse(
      readFileSync(join(homedir(), '.claude.json'), 'utf8'),
    );
    const { fetchedAtMs, utilization } =
      usageSchema.parse(file).cachedUsageUtilization;
    return {
      used: utilization.seven_day.utilization,
      resetsAt: utilization.seven_day.resets_at.getTime(),
      readAt: fetchedAtMs,
    };
  } catch {
    return undefined;
  }
}
