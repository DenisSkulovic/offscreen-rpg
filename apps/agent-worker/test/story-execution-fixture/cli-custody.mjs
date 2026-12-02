// D06 E1 credential and settlement custody helpers for the qualification CLI (D6-AC-H01 H02/H03). Test-only, node
// builtins only. Credentials: each protected URL file is read ONCE through a no-follow descriptor whose identity is
// bound to the lstat'd path; every later consumer (admission, identity inspection, migration, grants, runtime pool)
// receives the captured bytes through a snapshot fs, so a path changed after admission is never reopened. Captured
// values stay inside the returned closure: never journaled, never in a receipt. Settlement: bounded observation of an
// actual promise; a timer firing is reported as `timeout`, never as settlement.
import { Buffer } from 'node:buffer';
import * as nodeFs from 'node:fs';

const MAX_URL_BYTES = 4096;

export class CustodyRefusal extends Error {
  constructor(code) {
    super(code);
    this.name = 'CustodyRefusal';
    this.code = code;
  }
}
const refuse = (code) => {
  throw new CustodyRefusal(code);
};

/** Read one owner-only 0600 regular non-symlink file exactly once; returns {text, stat}. */
export function captureProtectedFile({ fs = nodeFs, file, uid, code }) {
  let before;
  try {
    before = fs.lstatSync(file);
  } catch {
    return refuse(`${code}-unreadable`);
  }
  if (before.isSymbolicLink() || !before.isFile())
    refuse(`${code}-not-regular`);
  if ((before.mode & 0o777) !== 0o600) refuse(`${code}-mode`);
  if (before.uid !== uid) refuse(`${code}-owner`);
  if (before.size > MAX_URL_BYTES) refuse(`${code}-size`);
  if (fs.realpathSync(file) !== file) refuse(`${code}-symlink-path`);
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  } catch {
    return refuse(`${code}-unreadable`);
  }
  try {
    const st = fs.fstatSync(fd);
    if (
      !st.isFile() ||
      st.dev !== before.dev ||
      st.ino !== before.ino ||
      (st.mode & 0o777) !== 0o600 ||
      st.uid !== uid ||
      st.size > MAX_URL_BYTES
    )
      refuse(`${code}-changed`);
    const buf = Buffer.alloc(st.size);
    let off = 0;
    while (off < st.size) {
      const n = fs.readSync(fd, buf, off, st.size - off, off);
      if (n === 0) break;
      off += n;
    }
    if (off !== st.size) refuse(`${code}-changed`);
    return { text: buf.toString('utf8'), stat: st };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Capture both credential files named by the validated manifest and return a snapshot fs plus private accessors.
 * The snapshot serves the captured bytes/stat for exactly those two paths and refuses any other way of opening them;
 * every other path delegates to the real fs.
 */
export function createCredentialSnapshot({ fs = nodeFs, postgres, uid }) {
  const captured = new Map();
  const urls = {};
  for (const [role, key] of [
    ['migration', 'migrationUrlFile'],
    ['runtime', 'runtimeUrlFile'],
  ]) {
    const file = postgres[key];
    const got = captureProtectedFile({ fs, file, uid, code: 'url-file' });
    captured.set(file, got);
    urls[role] = got.text.trim();
  }
  const guard =
    (name) =>
    (p, ...rest) => {
      if (captured.has(p)) refuse('credential-path-reopened');
      return fs[name](p, ...rest);
    };
  const snapshot = { ...fs };
  for (const name of ['openSync', 'createReadStream'])
    if (typeof fs[name] === 'function') snapshot[name] = guard(name);
  snapshot.lstatSync = (p, ...rest) =>
    captured.has(p) ? captured.get(p).stat : fs.lstatSync(p, ...rest);
  snapshot.statSync = (p, ...rest) =>
    captured.has(p) ? captured.get(p).stat : fs.statSync(p, ...rest);
  snapshot.realpathSync = (p, ...rest) =>
    captured.has(p) ? p : fs.realpathSync(p, ...rest);
  snapshot.readFileSync = (p, ...rest) => {
    if (!captured.has(p)) return fs.readFileSync(p, ...rest);
    const text = captured.get(p).text;
    const enc = typeof rest[0] === 'string' ? rest[0] : rest[0]?.encoding;
    return enc ? text : Buffer.from(text, 'utf8');
  };
  return Object.freeze({
    fs: Object.freeze(snapshot),
    connectionString: (role) => {
      if (!Object.hasOwn(urls, role)) refuse('credential-role');
      return urls[role];
    },
  });
}

/**
 * Bounded call: runs `fn`, resolves {state:'ok'|'failed'|'timeout'}; `ok` also carries the call's `value`. A timeout
 * does NOT cancel or settle anything; the underlying promise stays tracked by the caller and a late result is
 * discarded here (never promoted to success). A zero/negative budget times out on the next timer turn, but `fn` is
 * still started: a caller that must not act after its deadline checks the budget BEFORE calling.
 */
export function boundedCall(fn, ms, { setTimer, clearTimer }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (state, value) => {
      if (done) return;
      done = true;
      clearTimer(timer);
      resolve(state === 'ok' ? { state, value } : { state });
    };
    const timer = setTimer(() => finish('timeout'), Math.max(0, ms));
    Promise.resolve()
      .then(fn)
      .then(
        (value) => finish('ok', value),
        () => finish('failed'),
      );
  });
}
