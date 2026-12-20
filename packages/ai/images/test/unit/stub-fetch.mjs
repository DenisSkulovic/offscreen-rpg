// A fal stand-in for the live generator: each call is matched by method and URL against the
// test's routes, in order; anything unmatched throws, so no test can reach the network.

export const MODEL = 'fal-ai/flux/schnell';
export const SUBMIT_URL = 'https://queue.fal.run/fal-ai/flux/schnell';
export const REQUEST_ID = '764cabcf-b745-4b3e-ae38-1200304cf45b';
export const STATUS_URL = `https://queue.fal.run/fal-ai/flux/requests/${REQUEST_ID}/status`;
export const RESULT_URL = `https://queue.fal.run/fal-ai/flux/requests/${REQUEST_ID}`;
export const CREDENTIAL = 'key-id:key-secret';

export function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/** routes: [{ method, url (prefix match on the URL without query), respond: (init) => Response | throws }] */
export function stubFetch(routes) {
  const calls = [];
  const fetch = async (input, init = {}) => {
    const url = String(input);
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({ url, method, headers, body: init.body });
    const route = routes.find(
      (r) => r.method === method && url.split('?')[0] === r.url,
    );
    if (route === undefined) {
      throw new Error(`unexpected request ${method} ${url}`);
    }
    return route.respond(init);
  };
  return { fetch, calls };
}

export function falConfig(fetch) {
  return {
    kind: 'fal',
    credentials: CREDENTIAL,
    model: MODEL,
    unitPriceMicrousd: 3000,
    fetch,
  };
}

export const accepted = () =>
  json(200, {
    request_id: REQUEST_ID,
    status_url: STATUS_URL,
    response_url: RESULT_URL,
    cancel_url: `${RESULT_URL}/cancel`,
    queue_position: 0,
  });

export function transportFailure() {
  const error = new TypeError('fetch failed');
  error.cause = Object.assign(new Error('read ECONNRESET'), {
    code: 'ECONNRESET',
    syscall: 'read',
  });
  throw error;
}

export const request = {
  prompt: 'A lighthouse at dusk',
  width: 512,
  height: 512,
};
