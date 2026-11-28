import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { performance } from 'node:perf_hooks';

// Only the occupied dev E2 pre-intent synthetic specimen may use this route.
// No public proxy, credentials in argv, redirects, retries or TLS override.
const CONTEXT = 'kind-offscreen-dev';
const NAMESPACE = 'offscreen-dev-observability';
const SIGNALS = ['traces', 'logs', 'metrics'];
const REJECTED = { traces: 'rejectedSpans', logs: 'rejectedLogRecords', metrics: 'rejectedDataPoints' };
const LIMIT = 65_536;

function tlsFor(identity) {
  if (identity?.profileId !== 'dev' || identity.contextName !== CONTEXT ||
      identity.namespace !== NAMESPACE || identity.tuple?.contextName !== CONTEXT ||
      identity.tuple?.profileId !== 'dev') throw new Error('identity');
  const bytes = readFileSync(identity.snapshotPath);
  if (createHash('sha256').update(bytes).digest('hex') !== identity.snapshotSha256) throw new Error('snapshot');
  const config = JSON.parse(bytes);
  const selected = config.contexts?.find(c => c.name === CONTEXT)?.context;
  const cluster = config.clusters?.find(c => c.name === selected?.cluster)?.cluster;
  const user = config.users?.find(u => u.name === selected?.user)?.user;
  if (!cluster || !user || config.contexts.length !== 1 || config.clusters.length !== 1 ||
      cluster.server !== `https://127.0.0.1:${identity.tuple.port}` ||
      cluster['insecure-skip-tls-verify'] || cluster['proxy-url'] || cluster['tls-server-name'] ||
      cluster['certificate-authority'] || user.exec || user['auth-provider'] ||
      user.token || user.tokenFile || user.username || user.password || user['client-certificate'] || user['client-key']) {
    throw new Error('tls');
  }
  const decode = value => {
    if (typeof value !== 'string' || value.length === 0) throw new Error('tls');
    const result = Buffer.from(value, 'base64');
    if (result.length === 0 || result.toString('base64') !== value) throw new Error('tls');
    return result;
  };
  const ca = decode(cluster['certificate-authority-data']);
  if (createHash('sha256').update(ca).digest('hex') !== identity.tuple.caSha256) throw new Error('ca');
  return { server: cluster.server, ca, cert: decode(user['client-certificate-data']), key: decode(user['client-key-data']) };
}

function accepted(signal, value) {
  if (value == null || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => key !== 'partialSuccess')) return false;
  if (!Object.hasOwn(value, 'partialSuccess')) return true;
  const partial = value.partialSuccess;
  return partial != null && typeof partial === 'object' && !Array.isArray(partial) &&
    Object.keys(partial).every(key => key === REJECTED[signal] || key === 'errorMessage') &&
    (!Object.hasOwn(partial, REJECTED[signal]) || [0, '0'].includes(partial[REJECTED[signal]])) &&
    (!Object.hasOwn(partial, 'errorMessage') || partial.errorMessage === '');
}

// Resolve only on request close, not just HTTP end/error. The exclusive
// platform lock remains held until local request settlement. A remote result
// can still be ambiguous on transport failure: never retry or proceed.
function post(tls, signal, payload, requestImpl, parentSignal) {
  const body = Buffer.from(JSON.stringify(payload));
  if (!SIGNALS.includes(signal) || body.length > LIMIT) return Promise.resolve('payload-refused');
  const url = new URL(`/api/v1/namespaces/${NAMESPACE}/services/obs-collector:4318/proxy/v1/${signal}`, tls.server);
  const timeout = AbortSignal.timeout(10_000);
  const abort = parentSignal ? AbortSignal.any([parentSignal, timeout]) : timeout;
  if (abort.aborted) return Promise.resolve('cancelled');
  return new Promise(resolve => {
    let result = 'transport-failed';
    let req;
    let failed = false;
    const fail = code => { failed = true; result = code; };
    try {
      req = requestImpl(url, {
        ca: tls.ca, cert: tls.cert, key: tls.key, rejectUnauthorized: true,
        agent: false, method: 'POST', signal: abort,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Content-Length': body.length },
      }, response => {
        const chunks = [];
        let size = 0;
        response.on('error', () => fail('response-error'));
        response.on('aborted', () => fail('response-aborted'));
        response.on('data', chunk => {
          if (failed) return;
          size += chunk.length;
          if (size > LIMIT) {
            fail('response-limit');
            req.destroy();
          } else chunks.push(chunk);
        });
        response.on('end', () => {
          if (failed) return;
          if (response.complete !== true) return fail('response-incomplete');
          if (response.statusCode !== 200) {
            const status = response.statusCode;
            return fail(Number.isInteger(status) && status >= 100 && status <= 599 ? `http-${status}` : 'http-invalid');
          }
          try {
            result = accepted(signal, JSON.parse(Buffer.concat(chunks).toString('utf8'))) ? 'ok' : 'receipt-refused';
          } catch { fail('receipt-malformed'); }
        });
      });
      req.on('error', () => { if (!failed) fail(abort.aborted ? 'cancelled-or-timeout' : 'transport-failed'); });
      req.once('close', () => resolve(result));
      req.end(body);
    } catch {
      if (req) {
        fail('transport-failed');
        req.destroy();
      } else resolve('transport-failed');
    }
  });
}

/** Build the same synthetic specimen as the existing Python proof, then submit
 * once per signal via the exact authenticated API Service proxy. The caller
 * must run the existing query-only replay oracle before writing pending intent.
 */
export async function submitE2Marker(input) {
  const { custody, clusterIdentity, verifyIdentity, startChild, probePath, signal } = input;
  let markerIds;
  const fail = reasonCode => ({ ok: false, reasonCode, markerIds });
  const guard = () => {
    if (custody?.mode !== 'exclusive' || !Number.isInteger(custody.fd) ||
        typeof custody.assertPreIntentClear !== 'function' || signal?.aborted ||
        custody.assertPreIntentClear(CONTEXT) !== true || verifyIdentity?.() !== true) throw new Error('admission');
  };
  try {
    guard();
    const tls = tlsFor(clusterIdentity);
    const run = randomBytes(8).toString('hex');
    markerIds = {
      run, trace: randomBytes(16).toString('hex'), parent: randomBytes(8).toString('hex'),
      child: randomBytes(8).toString('hex'), marker: `obs-e04-${run}`,
      now: (BigInt(Date.now()) * 1_000_000n).toString(),
    };
    const now = input.now ?? (() => performance.now());
    const builder = startChild(input.python ?? '/usr/bin/python3', [
      '-B', '-c',
      'import runpy,json,sys; m=runpy.run_path(sys.argv[1]); d=json.loads(sys.argv[2]); d["now"]=int(d["now"]); print(json.dumps(m["build_payloads"](**d)))',
      probePath, JSON.stringify(markerIds),
    ], { fds: [custody.fd], deadline: now() + 20_000, now, signal, stdoutLimit: LIMIT, stderrLimit: LIMIT });
    const built = await builder.outcome;
    await builder.closed;
    if (!built?.ok || built.closeUnconfirmed) return fail('payload-builder-failed');
    const payloads = JSON.parse(built.stdout);
    if (!payloads || Object.keys(payloads).length !== SIGNALS.length ||
        !SIGNALS.every(key => Object.hasOwn(payloads, key) && payloads[key] && typeof payloads[key] === 'object')) return fail('payload-builder-invalid');
    for (const kind of SIGNALS) {
      guard();
      const result = await post(tls, kind, payloads[kind], input.requestImpl ?? httpsRequest, signal);
      if (result !== 'ok') return fail(`submit-${kind}-${result}`);
    }
    guard();
    return { ok: true, reasonCode: 'ok', markerIds };
  } catch {
    // Never include credentials, raw payload/response, or untrusted error text.
    return fail('marker-admission-or-builder-failed');
  }
}
