// Whether the Docker engine of a context is this machine's own, for the development launcher.
//
// Accepted are a local unix socket, and Docker Desktop (WSL2) on its own pipe. The probe answer and
// `/mnt/wsl/docker-desktop` are OBSERVED INTERNALS of Docker Desktop, seen on the version named in
// docker-identity.ts: a change in them makes this module refuse (fail closed).
//
// CLI (exit code 0 accepted, 1 refused, 2 usage):
//   node docker-engine.ts engine <context> <host> <skipTlsVerify>
//       <host> is the context's Endpoints.docker.Host, <skipTlsVerify> is `true` or `false`.
//       Runs `docker --context <context> info --format '{{.Name}}|{{.OSType}}|{{.OperatingSystem}}'`
//       by argv (no shell), only when the endpoint is the Desktop pipe candidate.
//       Prints `ok <via>` on stdout or `refuse <code>` on stderr.
//
// Reason codes (each distinct): engine-context, engine-host, engine-tls, engine-silent (no engine
// answered), engine-probe (another one did), engine-absent, and distro-underivable or wslpath-failed from docker-identity.ts.
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { accept, deriveDistro, realIo, refuse } from './docker-identity.ts';
import type { IdentityIo, Verdict } from './docker-identity.ts';

const DESKTOP_MARKER = '/mnt/wsl/docker-desktop';
const DESKTOP_CONTEXT = 'desktop-linux';
const DESKTOP_PIPE = 'npipe:////./pipe/dockerDesktopLinuxEngine';
const DESKTOP_PROBE = 'docker-desktop|linux|Docker Desktop';
const PROBE_FORMAT = '{{.Name}}|{{.OSType}}|{{.OperatingSystem}}';

export interface Engine {
  readonly context: string;
  readonly host: string;
  /** As Docker prints it. */
  readonly skipTlsVerify: string;
}

/** Whether the engine is this machine's; `probe` asks a Docker Desktop candidate who it is. */
export function acceptEngine(
  { context, host, skipTlsVerify }: Engine,
  probe: (context: string) => string,
  io: IdentityIo,
): Verdict {
  if (/^unix:\/\/\/.+/.test(host)) {
    return accept('unix-socket');
  }
  if (host !== DESKTOP_PIPE) {
    return refuse('engine-host');
  }
  if (context !== DESKTOP_CONTEXT) {
    return refuse('engine-context');
  }
  if (skipTlsVerify !== 'false') {
    return refuse('engine-tls');
  }
  const answer = probe(context).replace(/\r?\n$/, '');
  // Nothing, or only the separators of the format: no engine filled them in.
  if (/^\|*$/.test(answer)) {
    return refuse('engine-silent');
  }
  if (answer !== DESKTOP_PROBE) {
    return refuse('engine-probe');
  }
  const distro = deriveDistro(io);
  if ('ok' in distro) {
    return distro;
  }
  return io.existsSync(DESKTOP_MARKER)
    ? accept('desktop-pipe')
    : refuse('engine-absent');
}

function dockerProbe(context: string): string {
  try {
    return execFileSync(
      'docker',
      ['--context', context, 'info', '--format', PROBE_FORMAT],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 30_000,
      },
    );
  } catch {
    return '';
  }
}

/** The command: its exit code and what it prints. */
export function main(
  argv: readonly string[],
  probe: (context: string) => string = dockerProbe,
  io: IdentityIo = realIo(),
): { code: 0 | 1 | 2; out: string; err: string } {
  const [command, context, host, skipTlsVerify, ...rest] = argv;
  if (
    command !== 'engine' ||
    context === undefined ||
    host === undefined ||
    skipTlsVerify === undefined ||
    rest.length > 0
  ) {
    return {
      code: 2,
      out: '',
      err: 'usage: engine <context> <host> <skipTlsVerify>\n',
    };
  }
  const verdict = acceptEngine({ context, host, skipTlsVerify }, probe, io);
  return verdict.ok
    ? { code: 0, out: `ok ${verdict.via}\n`, err: '' }
    : { code: 1, out: '', err: `refuse ${verdict.code}\n` };
}

if (import.meta.main) {
  const { code, out, err } = main(process.argv.slice(2));
  process.stdout.write(out);
  process.stderr.write(err);
  process.exitCode = code;
}
