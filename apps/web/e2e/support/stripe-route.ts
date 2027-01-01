// A `--import` preload for the API and the Worker: what their Stripe SDK sends to Stripe goes to the stand-in
// (`stripe.ts`) on loopback. The SDK calls `https.request` on the module, so that it can be replaced.
// Erasable TypeScript, built-ins only.
import http from 'node:http';
import https from 'node:https';

const STRIPE = 'api.stripe.com';
const port = process.env.OFFSCREEN_E2E_STRIPE_PORT;

if (port) {
  const original = https.request;
  https.request = new Proxy(original, {
    apply(target, self, args: unknown[]) {
      const [options, ...rest] = args;
      if (
        typeof options !== 'object' ||
        options === null ||
        Reflect.get(options, 'host') !== STRIPE
      ) {
        return Reflect.apply(target, self, args) as unknown;
      }
      const local = { ...options, host: '127.0.0.1', port, agent: undefined };
      return Reflect.apply(http.request, http, [local, ...rest]) as unknown;
    },
  });
}
