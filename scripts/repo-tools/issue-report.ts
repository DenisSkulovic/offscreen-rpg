// What the scripts that report in an issue share (red-main.ts, advisories.ts): asking GitHub, and
// writing to the open issue of a title, or opening it. Needs GH_TOKEN and GITHUB_REPOSITORY.
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { z } from 'zod';

export interface IssueReport {
  title: string;
  type: string;
  labels: string[];
  body: string;
}

const issuesSchema = z.array(
  z.object({
    number: z.number(),
    title: z.string(),
    body: z.string().nullable(),
  }),
);

const gh = (...args: string[]): string =>
  execFileSync('gh', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
const toPath = (path: string): string =>
  `repos/${String(process.env.GITHUB_REPOSITORY)}/${path}`;

/** The answer of GitHub to a path of this repository. */
export const read = <T>(schema: z.ZodType<T>, path: string): T =>
  schema.parse(JSON.parse(gh('api', toPath(path))));

/** The same for a list, with all its pages. */
export const readAll = <T>(schema: z.ZodType<T[]>, path: string): T[] =>
  z
    .array(schema)
    .parse(JSON.parse(gh('api', '--paginate', '--slurp', toPath(path))))
    .flat();

/** The open issue with this title and these labels; `filter` narrows the search further. */
export function findOpenIssue(
  { title, labels }: Pick<IssueReport, 'title' | 'labels'>,
  filter = '',
) {
  return read(
    issuesSchema,
    `issues?state=open&labels=${labels.join(',')}&per_page=100${filter}`,
  ).find((issue) => issue.title === title);
}

/** Comments the text on the open issue, or opens the issue with it. */
export function writeIssue(issue: IssueReport, open: number | undefined): void {
  if (open !== undefined) {
    gh('issue', 'comment', String(open), '--body', issue.body);
    return;
  }
  gh(
    'api',
    toPath('issues'),
    ...['-f', `title=${issue.title}`],
    ...['-f', `type=${issue.type}`],
    ...issue.labels.flatMap((label) => ['-f', `labels[]=${label}`]),
    ...['-f', `body=${issue.body}`],
  );
}
