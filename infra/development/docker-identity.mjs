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
//   node docker-identity.mjs engine <context> <host> <skipTlsVerify>
//       <host> is the context's Endpoints.docker.Host, <skipTlsVerify> is `true` or `false`.
//       Runs `docker --context <context> info --format '{{.Name}}|{{.OSType}}|{{.OperatingSystem}}'`
//       by argv (no shell), only when the endpoint is the Desktop pipe candidate.
//       Prints `ok <via>` on stdout or `refuse <code>` on stderr.
//   node docker-identity.mjs verify <root> <inspectJsonFile>
//       <root> is the absolute checkout path; <inspectJsonFile> holds
//       {"reported": [<mount Source>...], "intended": [<path relative to root>...]}, i.e. the
//       reported bind sources of one container and the repository files expected to be bound.
//       Prints `ok <via>,...` on stdout or `refuse <code>` on stderr.
//
// Reason codes (each distinct): unc-distro-mismatch, unc-path-mismatch, distro-underivable,
// wslpath-failed, source-mismatch, opaque-malformed, opaque-distro-mismatch, hash-mismatch,
// entry-absent, entry-not-regular, stat-failed, inode-mismatch, dev-mismatch, realpath-differs,
// not-a-file, ambiguous, unmatched-reported, missing-expected, engine-context, engine-host,
// engine-tls, engine-probe, engine-absent.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { pathToFileURL } from 'node:url';

const MOUNT_BASE = '/mnt/wsl';
const OPAQUE_PREFIX = '/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/';
const MIRROR_DIR = `${MOUNT_BASE}/docker-desktop-bind-mounts`;
const DESKTOP_MARKER = `${MOUNT_BASE}/docker-desktop`;
const DESKTOP_CONTEXT = 'desktop-linux';
const DESKTOP_PIPE = 'npipe:////./pipe/dockerDesktopLinuxEngine';
const DESKTOP_PROBE = 'docker-desktop|linux|Docker Desktop';
const PROBE_FORMAT = '{{.Name}}|{{.OSType}}|{{.OperatingSystem}}';

const refuse = (code) => ({ ok: false, code });
const accept = (via) => ({ ok: true, via });

export function realIo() {
  return {
    statSync: (p) => statSync(p, { bigint: true }),
    lstatSync: (p) => lstatSync(p, { bigint: true }),
    realpathSync: (p) => realpathSync(p),
    existsSync: (p) => existsSync(p),
    wslpath: (p) =>
      execFileSync('wslpath', ['-w', p], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).replace(/\r?\n$/, ''),
  };
}

/** Distro from `wslpath -w /`, strictly `\\wsl.localhost\<distro>\`. Returns {distro} or a refusal. */
function deriveDistro(io) {
  let out;
  try {
    out = io.wslpath('/');
  } catch {
    return refuse('wslpath-failed');
  }
  const m =
    typeof out === 'string'
      ? /^\\\\wsl\.localhost\\([^\\/]+)\\$/.exec(out)
      : null;
  return m ? { distro: m[1] } : refuse('distro-underivable');
}

function entryIdentity(io, path) {
  let st;
  try {
    st = io.lstatSync(path);
  } catch (e) {
    return refuse(e && e.code === 'ENOENT' ? 'entry-absent' : 'stat-failed');
  }
  if (st.isSymbolicLink() || !st.isFile()) return refuse('entry-not-regular');
  return { dev: st.dev, ino: st.ino };
}

function sameOpaque(reported, sourcePath, distro, io) {
  const m =
    /^\/run\/desktop\/mnt\/host\/wsl\/docker-desktop-bind-mounts\/([^/]+)\/([^/]+)$/.exec(
      reported,
    );
  if (!m || !/^[0-9a-f]{64}$/.test(m[2])) return refuse('opaque-malformed');
  const [, reportedDistro, hash] = m;
  if (reportedDistro !== distro) return refuse('opaque-distro-mismatch');
  if (createHash('sha256').update(sourcePath, 'utf8').digest('hex') !== hash)
    return refuse('hash-mismatch');
  let real;
  try {
    real = io.realpathSync(sourcePath);
  } catch {
    return refuse('stat-failed');
  }
  if (real !== sourcePath) return refuse('realpath-differs');
  const entry = entryIdentity(io, `${MIRROR_DIR}/${reportedDistro}/${hash}`);
  if (entry.ok === false) return entry;
  let src;
  try {
    src = io.statSync(sourcePath);
  } catch {
    return refuse('stat-failed');
  }
  if (!src.isFile()) return refuse('not-a-file');
  // Compared as BigInt: inode numbers may exceed 2^53.
  if (BigInt(entry.ino) !== BigInt(src.ino)) return refuse('inode-mismatch');
  if (BigInt(entry.dev) !== BigInt(src.dev)) return refuse('dev-mismatch');
  return accept('opaque');
}

function sameUnc(reported, sourcePath, distro, io) {
  const m = /^\\\\wsl\.localhost\\([^\\]+)(?:\\|$)/.exec(reported);
  if (!m) return refuse('unc-path-mismatch');
  if (m[1] !== distro) return refuse('unc-distro-mismatch');
  let expected;
  try {
    expected = io.wslpath(sourcePath);
  } catch {
    return refuse('wslpath-failed');
  }
  return expected === reported ? accept('unc') : refuse('unc-path-mismatch');
}

export function sameBindSource(reported, intended, io) {
  if (typeof reported !== 'string' || typeof intended !== 'string')
    return refuse('source-mismatch');
  if (reported === intended) return accept('exact');
  const isUnc = reported.startsWith('\\\\');
  if (!isUnc && !reported.startsWith(OPAQUE_PREFIX))
    return refuse('source-mismatch');
  const d = deriveDistro(io);
  if (d.ok === false) return d;
  return isUnc
    ? sameUnc(reported, intended, d.distro, io)
    : sameOpaque(reported, intended, d.distro, io);
}

/** One-to-one: every reported source matches exactly one distinct intended source and vice versa. */
export function verifyBindMounts(reportedList, intendedList, io) {
  const used = new Set();
  const vias = [];
  for (const reported of reportedList) {
    const hits = [];
    for (let i = 0; i < intendedList.length; i += 1) {
      const r = sameBindSource(reported, intendedList[i], io);
      if (r.ok) hits.push({ i, via: r.via });
    }
    if (hits.length === 0) return refuse('unmatched-reported');
    if (hits.length > 1 || used.has(hits[0].i)) return refuse('ambiguous');
    used.add(hits[0].i);
    vias.push(hits[0].via);
  }
  if (used.size !== intendedList.length) return refuse('missing-expected');
  return accept(vias.join(','));
}

export function acceptEngine({ context, host, skipTlsVerify, probe }, io) {
  if (typeof host === 'string' && /^unix:\/\/\/.+/.test(host))
    return accept('unix-socket');
  if (host !== DESKTOP_PIPE) return refuse('engine-host');
  if (context !== DESKTOP_CONTEXT) return refuse('engine-context');
  if (skipTlsVerify !== false && skipTlsVerify !== 'false')
    return refuse('engine-tls');
  if (
    typeof probe !== 'string' ||
    probe.replace(/\r?\n$/, '') !== DESKTOP_PROBE
  )
    return refuse('engine-probe');
  const d = deriveDistro(io);
  if (d.ok === false) return d;
  if (!io.existsSync(DESKTOP_MARKER)) return refuse('engine-absent');
  return accept('desktop-pipe');
}

function dockerProbe(context) {
  try {
    return execFileSync(
      'docker',
      ['--context', context, 'info', '--format', PROBE_FORMAT],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 30000,
      },
    );
  } catch {
    return '';
  }
}

/** CLI body; `deps` injects io, the probe and the file reader for tests. */
export function main(argv, deps = {}) {
  const io = deps.io ?? realIo();
  const probeOf = deps.probe ?? dockerProbe;
  const readFile = deps.readFile ?? ((p) => readFileSync(p, 'utf8'));
  const [cmd, ...args] = argv;
  let result;
  if (cmd === 'engine' && args.length === 3) {
    const [context, host, skipTlsVerify] = args;
    const probe =
      host === DESKTOP_PIPE && context === DESKTOP_CONTEXT
        ? probeOf(context)
        : '';
    result = acceptEngine({ context, host, skipTlsVerify, probe }, io);
  } else if (cmd === 'verify' && args.length === 2) {
    const [root, file] = args;
    let reported;
    let intended;
    try {
      const doc = JSON.parse(readFile(file));
      reported = doc.reported;
      intended = doc.intended.map((rel) => `${root}/${rel}`);
      if (
        !Array.isArray(reported) ||
        !reported.every((s) => typeof s === 'string') ||
        !root.startsWith('/')
      )
        throw new Error('shape');
    } catch {
      return {
        code: 2,
        out: '',
        err: 'usage: verify <absolute-root> <inspectJsonFile>\n',
      };
    }
    result = verifyBindMounts(reported, intended, io);
  } else {
    return {
      code: 2,
      out: '',
      err: 'usage: engine <context> <host> <skipTlsVerify> | verify <root> <inspectJsonFile>\n',
    };
  }
  return result.ok
    ? { code: 0, out: `ok ${result.via}\n`, err: '' }
    : { code: 1, out: '', err: `refuse ${result.code}\n` };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const r = main(process.argv.slice(2));
  process.stdout.write(r.out);
  process.stderr.write(r.err);
  process.exitCode = r.code;
}
