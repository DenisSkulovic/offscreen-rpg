// Provider-free stand-in for GET /api/me and one owner-tag guarded private read.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

export function startApi(port = 3911) {
  const state = { log: [], refuseBrowserReads: false };
  const tagOf = (user, session) =>
    'v1.player.' + createHash('sha256').update(`${user}|${session}`).digest('hex');
  const server = createServer((req, res) => {
    const sid = /(?:^|; )sid=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    const [user, session] = sid?.split('.') ?? [];
    const sent = req.headers['x-offscreen-owner'];
    const ssr = req.headers['x-ssr'] === '1';
    const send = (status, body) => {
      state.log.push({ path: req.url, cookie: sid ?? null, sent: sent?.slice(10, 16) ?? null, ssr, status });
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (!user) return send(401, { code: 'unauthenticated' });
    const tag = tagOf(user, session);
    if (req.url === '/api/me') {
      return send(200, { id: user, name: user, email: `${user}@example.invalid`, ownerTag: tag });
    }
    if (sent !== tag || (state.refuseBrowserReads && !ssr)) {
      return send(409, { code: 'web_owner_changed' });
    }
    return send(200, { text: `SECRET-${sid}-${req.url.split('/').pop()}` });
  });
  server.listen(port, '127.0.0.1');
  return { state, tagOf, close: () => server.close() };
}
