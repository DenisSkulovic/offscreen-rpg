// Preloaded into the `reconcile` command of a test: its SDK reaches the stand-in Stripe on this
// machine instead of api.stripe.com, so no test contacts Stripe.
import http from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';

const port = Number(process.env.FAKE_STRIPE_PORT);

function toLocalhost(options: http.RequestOptions): http.ClientRequest {
  const request = http.request({
    method: options.method,
    path: options.path,
    headers: options.headers,
    host: '127.0.0.1',
    port,
  });
  // The SDK sends its body once a TLS connection is made.
  request.once('socket', (socket) =>
    socket.once('connect', () => socket.emit('secureConnect')),
  );
  return request;
}

Object.assign(https, { request: toLocalhost });
syncBuiltinESMExports();
