// Docker Desktop (WSL2) bind-source and engine identity for the development launcher.
// Node built-ins only; pure decision functions over an injected `io`, plus a small CLI.
//
// OBSERVED INTERNALS, NOT AN UPSTREAM API: the opaque source form
// `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/<distro>/<hash>`, its WSL-visible mirror
// `/mnt/wsl/docker-desktop-bind-mounts/<distro>/<hash>`, the rule hash == sha256(utf8 bind source
// file path) and the `/mnt/wsl/docker-desktop` probe were observed on one Docker Desktop version
// (client 29.9.3, Compose 5.7.0, 2026-12-05). A change in Docker Desktop makes this module refuse
// (fail closed); it is not a stable contract.
//
// Equivalence is identity, not spelling. A reported bind Source is accepted for the intended Linux
// source path P only when it is: exact (reported === P); UNC (reported === `wslpath -w P`, with the
// distro derived from `wslpath -w /`); or opaque (distro equals the derived distro, hash is 64
// lowercase hex equal to sha256(P), realpath(P) === P, the mirror entry is a regular non-symlink
// file, and its BigInt dev:ino equals that of P). There is no label input: labels never rescue a
// bad source. The distro comes only from io.wslpath('/') (`\\wsl.localhost\<distro>\`); the
// environment (WSL_DISTRO_NAME) is never read, and nothing overrides the mount base.
//
// CLI (real io hard-wired; exit code 0 accepted, 1 refused, 2 usage):
//   node docker-identity.ts engine <context> <host> <skipTlsVerify>
//       <host> is the context's Endpoints.docker.Host, <skipTlsVerify> is `true` or `false`.
//       Runs `docker --context <context> info --format '{{.Name}}|{{.OSType}}|{{.OperatingSystem}}'`
//       by argv (no shell), only when the endpoint is the Desktop pipe candidate.
//       Prints `ok <via>` on stdout or `refuse <code>` on stderr.
//
// Reason codes (each distinct): unc-distro-mismatch, unc-path-mismatch, distro-underivable,
// wslpath-failed, source-mismatch, opaque-malformed, opaque-distro-mismatch, hash-mismatch,
// entry-absent, entry-not-regular, stat-failed, inode-mismatch, dev-mismatch, realpath-differs,
// not-a-file, ambiguous, unmatched-reported, missing-expected, engine-context, engine-host,
// engine-tls, engine-probe, engine-absent.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import type { BigIntStats } from 'node:fs';
import process from 'node:process';
import { codeOf } from './errors.ts';

const MOUNT_BASE = '/mnt/wsl';
const OPAQUE_PREFIX = '/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/';
const MIRROR_DIR = `${MOUNT_BASE}/docker-desktop-bind-mounts`;
const DESKTOP_MARKER = `${MOUNT_BASE}/docker-desktop`;
const DESKTOP_CONTEXT = 'desktop-linux';
const DESKTOP_PIPE = 'npipe:////./pipe/dockerDesktopLinuxEngine';
const DESKTOP_PROBE = 'docker-desktop|linux|Docker Desktop';
const PROBE_FORMAT = '{{.Name}}|{{.OSType}}|{{.OperatingSystem}}';

interface Refused {
  readonly ok: false;
  readonly code: string;
}
export type Verdict = { readonly ok: true; readonly via: string } | Refused;

const refuse = (code: string): Refused => ({ ok: false, code });
const accept = (via: string): Verdict => ({ ok: true, via });

type Stats = Pick<BigIntStats, 'dev' | 'ino' | 'isFile' | 'isSymbolicLink'>;

/** What the decisions ask of this machine. */
export interface IdentityIo {
  statSync(path: string): Stats;
  lstatSync(path: string): Stats;
  realpathSync(path: string): string;
  existsSync(path: string): boolean;
  /** The Windows spelling of a path. */
  wslpath(path: string): string;
}

export function realIo(): IdentityIo {
  return {
    statSync: (path) => statSync(path, { bigint: true }),
    lstatSync: (path) => lstatSync(path, { bigint: true }),
    realpathSync: (path) => realpathSync(path),
    existsSync: (path) => existsSync(path),
    wslpath: (path) =>
      execFileSync('wslpath', ['-w', path], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).replace(/\r?\n$/, ''),
  };
}

/** What a step answers, or the refusal it ends in when it throws. */
function attempt<T>(step: () => T, code: string): { value: T } | Refused {
  try {
    return { value: step() };
  } catch {
    return refuse(code);
  }
}

/** Distro from `wslpath -w /`, strictly `\\wsl.localhost\<distro>\`. */
function deriveDistro(io: IdentityIo): { value: string } | Refused {
  const root = attempt(() => io.wslpath('/'), 'wslpath-failed');
  if ('ok' in root) {
    return root;
  }
  const [, distro] = /^\\\\wsl\.localhost\\([^\\/]+)\\$/.exec(root.value) ?? [];
  return distro === undefined
    ? refuse('distro-underivable')
    : { value: distro };
}

/** The mirror entry itself, never what a link of that name points to. */
function readEntry(io: IdentityIo, path: string): { value: Stats } | Refused {
  try {
    const entry = io.lstatSync(path);
    return entry.isSymbolicLink() || !entry.isFile()
      ? refuse('entry-not-regular')
      : { value: entry };
  } catch (error) {
    return refuse(codeOf(error) === 'ENOENT' ? 'entry-absent' : 'stat-failed');
  }
}

/** The mirror entry and the source are one file: same device, same inode. */
function sameFile(entryPath: string, source: string, io: IdentityIo): Verdict {
  const entry = readEntry(io, entryPath);
  if ('ok' in entry) {
    return entry;
  }
  const stats = attempt(() => io.statSync(source), 'stat-failed');
  if ('ok' in stats) {
    return stats;
  }
  if (!stats.value.isFile()) {
    return refuse('not-a-file');
  }
  // BigInt: inode numbers may exceed 2^53.
  if (entry.value.ino !== stats.value.ino) {
    return refuse('inode-mismatch');
  }
  return entry.value.dev === stats.value.dev
    ? accept('opaque')
    : refuse('dev-mismatch');
}

function sameOpaque(
  reported: string,
  source: string,
  distro: string,
  io: IdentityIo,
): Verdict {
  const [, reportedDistro, hash] =
    /^([^/]+)\/([0-9a-f]{64})$/.exec(reported.slice(OPAQUE_PREFIX.length)) ??
    [];
  if (reportedDistro === undefined || hash === undefined) {
    return refuse('opaque-malformed');
  }
  if (reportedDistro !== distro) {
    return refuse('opaque-distro-mismatch');
  }
  if (createHash('sha256').update(source, 'utf8').digest('hex') !== hash) {
    return refuse('hash-mismatch');
  }
  const real = attempt(() => io.realpathSync(source), 'stat-failed');
  if ('ok' in real) {
    return real;
  }
  return real.value === source
    ? sameFile(`${MIRROR_DIR}/${distro}/${hash}`, source, io)
    : refuse('realpath-differs');
}

function sameUnc(
  reported: string,
  source: string,
  distro: string,
  io: IdentityIo,
): Verdict {
  const [, reportedDistro] =
    /^\\\\wsl\.localhost\\([^\\]+)(?:\\|$)/.exec(reported) ?? [];
  if (reportedDistro === undefined) {
    return refuse('unc-path-mismatch');
  }
  if (reportedDistro !== distro) {
    return refuse('unc-distro-mismatch');
  }
  const expected = attempt(() => io.wslpath(source), 'wslpath-failed');
  if ('ok' in expected) {
    return expected;
  }
  return expected.value === reported
    ? accept('unc')
    : refuse('unc-path-mismatch');
}

/** Whether a source that Docker reported, whatever it is, names the intended Linux path. */
export function sameBindSource(
  reported: unknown,
  intended: string,
  io: IdentityIo,
): Verdict {
  if (typeof reported !== 'string') {
    return refuse('source-mismatch');
  }
  if (reported === intended) {
    return accept('exact');
  }
  const isUnc = reported.startsWith('\\\\');
  if (!isUnc && !reported.startsWith(OPAQUE_PREFIX)) {
    return refuse('source-mismatch');
  }
  const distro = deriveDistro(io);
  if ('ok' in distro) {
    return distro;
  }
  return isUnc
    ? sameUnc(reported, intended, distro.value, io)
    : sameOpaque(reported, intended, distro.value, io);
}

/** One-to-one: every reported source matches exactly one distinct intended source and vice versa. */
export function verifyBindMounts(
  reportedSources: readonly unknown[],
  intendedSources: readonly string[],
  io: IdentityIo,
): Verdict {
  const used = new Set<number>();
  const vias: string[] = [];
  for (const reported of reportedSources) {
    const hits = intendedSources.flatMap((intended, index) => {
      const verdict = sameBindSource(reported, intended, io);
      return verdict.ok ? [{ index, via: verdict.via }] : [];
    });
    const [hit] = hits;
    if (hit === undefined) {
      return refuse('unmatched-reported');
    }
    if (hits.length > 1 || used.has(hit.index)) {
      return refuse('ambiguous');
    }
    used.add(hit.index);
    vias.push(hit.via);
  }
  return used.size === intendedSources.length
    ? accept(vias.join(','))
    : refuse('missing-expected');
}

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
  if (probe(context).replace(/\r?\n$/, '') !== DESKTOP_PROBE) {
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
