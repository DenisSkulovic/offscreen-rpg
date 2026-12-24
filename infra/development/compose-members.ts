// Which members of a Compose project exist and whether they belong to this checkout
// (OBG-19, OBP-7): a member belongs when Compose created it from the checkout's directory. Docker
// Desktop under WSL reports that directory in its `\\wsl.localhost\…` spelling, which
// `sameBindSource` accepts as the same path.
//
//   node compose-members.ts <root> <docker-context> <project> <member>...
//
// prints one `<member> <status> <health>` line per named member (`<member> absent none` when it has
// no container), or the reason and exits 1 when a member was created from another directory.
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { z } from 'zod';
import { realIo, sameBindSource } from './docker-identity.ts';
import type { IdentityIo } from './docker-identity.ts';
import { messageOf } from './errors.ts';

const INSPECT =
  '{"labels":{{json .Config.Labels}},"status":{{json .State.Status}},"health":"{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}"}';

const Inspected = z.object({
  labels: z.record(z.string(), z.string()),
  status: z.string(),
  health: z.string(),
});

/** Runs one Docker command and returns what it prints. */
export type Docker = (args: readonly string[]) => string;

const dockerCli =
  (context: string): Docker =>
  (args) =>
    execFileSync('docker', ['--context', context, ...args], {
      encoding: 'utf8',
      timeout: 30_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });

const linesOf = (text: string) => text.split('\n').filter(Boolean);

/** Every container of the project, running or not. */
function inspectProject(project: string, docker: Docker) {
  const ids = linesOf(
    docker([
      'ps',
      '--all',
      '--quiet',
      '--filter',
      `label=com.docker.compose.project=${project}`,
    ]),
  );
  return ids.length === 0
    ? []
    : linesOf(docker(['inspect', '--format', INSPECT, ...ids])).map((line) =>
        Inspected.parse(JSON.parse(line)),
      );
}

export interface MemberQuery {
  readonly root: string;
  readonly project: string;
  readonly names: readonly string[];
}

export function members(
  { root, project, names }: MemberQuery,
  docker: Docker,
  io: IdentityIo = realIo(),
): string[] {
  const found = new Map<string, string>();
  for (const { labels, status, health } of inspectProject(project, docker)) {
    const member = labels['com.docker.compose.service'];
    if (member === undefined || !names.includes(member)) {
      continue;
    }
    const directory = labels['com.docker.compose.project.working_dir'];
    if (!sameBindSource(directory, root, io).ok) {
      throw new Error(
        `the ${member} container of project ${project} was created from another directory`,
      );
    }
    if (found.has(member)) {
      throw new Error(
        `project ${project} has more than one ${member} container`,
      );
    }
    found.set(member, `${status} ${health}`);
  }
  return names.map(
    (member) => `${member} ${found.get(member) ?? 'absent none'}`,
  );
}

if (import.meta.main) {
  const [root, context, project, ...names] = process.argv.slice(2);
  if (!root || !context || !project || names.length === 0) {
    process.stderr.write(
      'usage: compose-members.ts <root> <docker-context> <project> <member>...\n',
    );
    process.exit(2);
  }
  try {
    const found = members({ root, project, names }, dockerCli(context));
    process.stdout.write(`${found.join('\n')}\n`);
  } catch (error) {
    process.stdout.write(`${messageOf(error)}\n`);
    process.exit(1);
  }
}
