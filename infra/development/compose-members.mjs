// Which members of a Compose project exist and whether they belong to this checkout
// (OBG-19, OBP-7): a member belongs when Compose created it from the checkout's directory. Docker
// Desktop under WSL reports that directory in its `\\wsl.localhost\…` spelling, which
// `sameBindSource` accepts as the same path.
//
//   node compose-members.mjs <root> <docker-context> <project> <member>...
//
// prints one `<member> <status> <health>` line per named member (`<member> absent none` when it has
// no container), or the reason and exits 1 when a member was created from another directory.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { realIo, sameBindSource } from './docker-identity.mjs';

const INSPECT =
  '{"labels":{{json .Config.Labels}},"status":{{json .State.Status}},"health":"{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}"}';

function dockerCli(context) {
  return (args) =>
    execFileSync('docker', ['--context', context, ...args], {
      encoding: 'utf8',
      timeout: 30_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
}

export function members(
  { root, context, project, names },
  docker = dockerCli(context),
  io = realIo(),
) {
  const ids = docker([
    'ps',
    '--all',
    '--quiet',
    '--filter',
    `label=com.docker.compose.project=${project}`,
  ])
    .split('\n')
    .filter(Boolean);
  const inspected = ids.length
    ? docker(['inspect', '--format', INSPECT, ...ids])
        .split('\n')
        .filter(Boolean)
    : [];
  const found = new Map();
  for (const line of inspected) {
    const { labels, status, health } = JSON.parse(line);
    const member = labels['com.docker.compose.service'];
    if (!names.includes(member)) continue;
    if (
      !sameBindSource(
        labels['com.docker.compose.project.working_dir'],
        root,
        io,
      ).ok
    ) {
      throw new Error(
        `the ${member} container of project ${project} was created from another directory`,
      );
    }
    if (found.has(member))
      throw new Error(
        `project ${project} has more than one ${member} container`,
      );
    found.set(member, `${status} ${health}`);
  }
  return names.map(
    (member) => `${member} ${found.get(member) ?? 'absent none'}`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [root, context, project, ...names] = process.argv.slice(2);
  if (!root || !context || !project || names.length === 0) {
    process.stderr.write(
      'usage: compose-members.mjs <root> <docker-context> <project> <member>...\n',
    );
    process.exit(2);
  }
  try {
    process.stdout.write(
      `${members({ root, context, project, names }).join('\n')}\n`,
    );
  } catch (error) {
    process.stdout.write(`${error.message}\n`);
    process.exit(1);
  }
}
