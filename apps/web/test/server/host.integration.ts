import { connect } from 'node:net';
import { expect, test } from '@playwright/test';
import { startStubApi, type StubApi } from './support/stub-api';
import { startWebServer, type WebServer } from './support/web-server';

let api: StubApi;

/**
 * Writes a request as it stands and answers with what came back, once the server has closed the
 * connection or been silent for five seconds.
 */
function exchange(origin: string, head: string[], body: Buffer | string = '') {
  return new Promise<string>((resolve) => {
    const socket = connect(Number(new URL(origin).port), '127.0.0.1');
    let received = '';
    const done = () => {
      socket.destroy();
      resolve(received);
    };
    socket.setTimeout(5_000, done);
    socket.on('data', (chunk: Buffer) => (received += chunk.toString()));
    // A server that refuses a body closes while it is still being sent.
    socket.on('error', done);
    socket.on('close', done);
    socket.write(`${[...head, 'Host: web.test'].join('\r\n')}\r\n\r\n`);
    socket.write(body);
  });
}

/** Every header of WEB-24 and WEB-26, as a refusal sends them. */
const REFUSAL_HEADERS = [
  'x-content-type-options: nosniff',
  'referrer-policy: strict-origin-when-cross-origin',
  'x-frame-options: deny',
  'cross-origin-opener-policy: same-origin',
  'cross-origin-resource-policy: same-origin',
  "content-security-policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  'permissions-policy: camera=(), microphone=(), geolocation=(), payment=()',
];

/** Sends the start of a request and answers whether the server closes the connection in time. */
function closedByServer(origin: string, head: string[], body: string) {
  return new Promise<boolean>((resolve) => {
    const socket = connect(Number(new URL(origin).port), '127.0.0.1');
    const done = (closed: boolean) => {
      resolve(closed);
      socket.destroy();
    };
    socket.setTimeout(20_000, () => {
      done(false);
    });
    // Read, so that the end of the connection is seen.
    socket.resume();
    socket.on('error', () => {
      done(true);
    });
    socket.on('close', () => {
      done(true);
    });
    socket.write(`${[...head, 'Host: web.test'].join('\r\n')}\r\n\r\n`);
    socket.write(body);
  });
}

function defined<T>(value: T | undefined, what: string): T {
  if (value === undefined) {
    throw new Error(`${what} is undefined`);
  }
  return value;
}

test.beforeAll(async () => {
  api = await startStubApi();
});
test.afterAll(async () => {
  await api.close();
});

/** The policy's directives by name. */
function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .flatMap(([name, ...values]): [string, string[]][] =>
        name ? [[name, values]] : [],
      ),
  );
}

test.describe('a running server', () => {
  let web: WebServer;

  test.beforeAll(async () => {
    web = await startWebServer(api.port);
  });
  test.afterAll(async () => {
    await web.stop();
  });

  test('WEB-3 an unknown path answers 404 with the not-found page', async ({
    request,
  }) => {
    const response = await request.get(`${web.origin}/no-such-page`);
    expect(response.status()).toBe(404);
    expect(await response.text()).toContain('Page not found');
  });

  for (const path of ['/browser-reports', '/sign-in', '/no-such-page']) {
    test(`WEB-90 a long body to ${path} is refused before it is sent`, async () => {
      const answer = await exchange(web.origin, [
        `POST ${path} HTTP/1.1`,
        'Content-Type: application/json',
        'Content-Length: 4097',
      ]);

      expect(answer.split('\r\n')[0]).toBe('HTTP/1.1 413 Payload Too Large');
      expect(answer.toLowerCase().split('\r\n')).toEqual(
        expect.arrayContaining(REFUSAL_HEADERS),
      );
    });
  }

  test('WEB-90 a body of no declared length is refused', async () => {
    const answer = await exchange(
      web.origin,
      ['POST /sign-in HTTP/1.1', 'Transfer-Encoding: chunked'],
      '1\r\nx\r\n0\r\n\r\n',
    );

    expect(answer.split('\r\n')[0]).toBe('HTTP/1.1 411 Length Required');
    expect(answer.toLowerCase().split('\r\n')).toEqual(
      expect.arrayContaining(REFUSAL_HEADERS),
    );
  });

  for (const [way, headers] of [
    ['through the proxy', []],
    ['past the proxy', ['next-router-prefetch: 1']],
  ] as const) {
    test(`WEB-93 a body that does not arrive ${way} ends the connection`, async () => {
      const closed = await closedByServer(
        web.origin,
        [
          'POST /browser-reports?q=never-to-be-printed HTTP/1.1',
          'Content-Type: application/json',
          'Content-Length: 100',
          ...headers,
        ],
        '{',
      );

      expect(closed).toBe(true);
      expect(web.output()).not.toContain('never-to-be-printed');
    });
  }

  test('WEB-47 WEB-90 a body too long for the server prints no address', async () => {
    const length = 11 * 1024 * 1024;

    await exchange(
      web.origin,
      [
        'POST /browser-reports?q=not-to-be-printed HTTP/1.1',
        'Content-Type: application/json',
        `Content-Length: ${String(length)}`,
        'Connection: close',
      ],
      Buffer.alloc(length, 32),
    );

    expect(web.output()).not.toContain('not-to-be-printed');
  });

  test('WEB-19 WEB-20 the built application has no inspection page', async ({
    request,
  }) => {
    const response = await request.get(
      `${web.origin}/dev/stories/00000000-0000-4000-8000-000000000001`,
    );
    expect(response.status()).toBe(404);
    expect(await response.text()).toContain('Page not found');
  });

  test('WEB-24 WEB-26 WEB-27 a page carries the security headers and no X-Powered-By', async ({
    request,
  }) => {
    const response = await request.get(`${web.origin}/sign-in`);
    const headers = response.headers();
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['x-frame-options']).toBe('DENY');
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment']) {
      expect(headers['permissions-policy']).toContain(`${feature}=()`);
    }
    expect(headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(headers['x-powered-by']).toBeUndefined();
  });

  test('WEB-25 each page response has its own nonce, and every script carries it', async ({
    request,
  }) => {
    const nonces = [];
    for (const path of ['/sign-in', '/sign-in', '/']) {
      const response = await request.get(`${web.origin}${path}`);
      const policies = response
        .headersArray()
        .filter((h) => h.name.toLowerCase() === 'content-security-policy')
        .map((h) => directives(h.value));
      const page = defined(
        policies.find((p) => p.has('script-src')),
        'a policy with script-src',
      );
      const script = defined(page.get('script-src'), 'script-src');
      const nonce = script.find((v) => v.startsWith("'nonce-"));
      expect(nonce).toBeDefined();
      expect(script).toContain("'strict-dynamic'");
      expect(script).not.toContain("'unsafe-inline'");
      expect(script).not.toContain("'unsafe-eval'");
      for (const name of [
        'default-src',
        'connect-src',
        'img-src',
        'font-src',
      ]) {
        expect(page.get(name)?.[0], name).toBe("'self'");
      }
      expect(page.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
      expect(page.get('object-src')).toEqual(["'none'"]);
      expect(page.get('base-uri')).toEqual(["'self'"]);
      expect(page.get('frame-ancestors')).toEqual(["'none'"]);
      const value = defined(nonce, 'nonce').slice("'nonce-".length, -1);
      const scripts = (await response.text()).match(/<script\b[^>]*>/g) ?? [];
      expect(scripts.length).toBeGreaterThan(0);
      for (const tag of scripts) {
        expect(tag).toContain(`nonce="${value}"`);
      }
      nonces.push(value);
    }
    expect(new Set(nonces).size).toBe(nonces.length);
  });

  test('WEB-25 the sign-in page runs under its policy without a violation', async ({
    page,
  }) => {
    const violations: string[] = [];
    await page.exposeFunction('reportViolation', (report: string) => {
      violations.push(report);
    });
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        // `exposeFunction` puts `reportViolation` on the page's window.
        const report: unknown = Reflect.get(window, 'reportViolation');
        if (typeof report === 'function') {
          Reflect.apply(report, window, [
            `${event.violatedDirective} ${event.blockedURI}`,
          ]);
        }
      });
    });
    // A signed-in visitor is sent on to Home, so this one has no session.
    api.meStatus = 401;
    try {
      await page.goto(`${web.origin}/sign-in`);
      await expect(
        page.getByRole('heading', { name: 'Sign in' }),
      ).toBeVisible();
    } finally {
      api.meStatus = 200;
    }
    await page.waitForLoadState('networkidle');
    expect(violations).toEqual([]);
  });

  test('WEB-30 Try again recovers a page whose read on the server failed, once the read succeeds', async ({
    page,
  }) => {
    api.meStatus = 500;
    try {
      await page.goto(`${web.origin}/account`);
      await expect(
        page.getByRole('heading', { name: 'Something went wrong' }),
      ).toBeVisible();
    } finally {
      api.meStatus = 200;
    }
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Account' })).toBeVisible();
  });

  test('WEB-76 with export off, the record of a failed page names the error class and reference', async ({
    request,
  }) => {
    const earlier = web.output().length;
    const record = () =>
      web
        .output()
        .slice(earlier)
        .split('\n')
        .find((line) => line.includes('"msg":"request failed"')) ?? '';
    api.meStatus = 500;
    try {
      await request.get(`${web.origin}/account`);
    } finally {
      api.meStatus = 200;
    }
    await expect.poll(record).toContain('"errorClass":"SessionBackendError"');
    expect(record()).toMatch(/"reference":"\d+"/);
  });

  test.fail(
    'WEB-81 the output of the server holds no message and no stack of a failed request',
    { annotation: { type: 'todo', description: 'not built' } },
    async ({ request }) => {
      const earlier = web.output().length;
      const written = () => web.output().slice(earlier);
      api.meStatus = 500;
      try {
        await request.get(`${web.origin}/account`);
      } finally {
        api.meStatus = 200;
      }
      await expect.poll(written).toContain('"msg":"request failed"');
      expect(written()).not.toContain('Identity service unavailable');
      expect(written()).not.toMatch(/\n\s+at /);
    },
  );

  test('WEB-64 WEB-25 the image optimizer address is a missing page, with the script policy', async ({
    request,
  }) => {
    // An optimizer answers 400 here: `/sign-in` exists and is no image.
    const response = await request.get(
      `${web.origin}/_next/image?url=%2Fsign-in&w=640&q=75`,
    );
    expect(response.status()).toBe(404);
    expect(response.headers()['content-security-policy']).toContain(
      "'strict-dynamic'",
    );
  });

  test('WEB-34 readiness answers 200 and is never cached', async ({
    request,
  }) => {
    const response = await request.get(`${web.origin}/healthz/ready`);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-store');
  });

  test('WEB-60 WEB-78 every header link of a signed-in page is a 44 px touch target', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(`${web.origin}/account`);
    const nav = page.getByRole('navigation', { name: 'Primary' });
    for (const name of [
      'Storyhand',
      'Home',
      'My stories',
      'New story',
      'Account',
    ]) {
      const link = nav.getByRole('link', { name, exact: true });
      await expect(link).toBeInViewport({ ratio: 1 });
      const box = await link.boundingBox();
      expect(box?.height, name).toBeGreaterThanOrEqual(44);
      expect(box?.width, name).toBeGreaterThanOrEqual(44);
    }
  });

  test('WEB-46 a private page forbids storage by any cache', async ({
    request,
  }) => {
    const response = await request.get(`${web.origin}/account`, {
      maxRedirects: 0,
    });
    expect(response.status()).toBe(200);
    const cacheControl = response.headers()['cache-control'] ?? '';
    expect(cacheControl).toContain('private');
    expect(cacheControl).toContain('no-store');
  });
});

test.describe('the process lifecycle', () => {
  test('WEB-7 an invalid API origin stops the server before it serves, naming only the setting', async () => {
    const web = await startWebServer(
      api.port,
      { API_INTERNAL_URL: 'http://evil.example:3001' },
      { waitReady: false },
    );
    try {
      const code = await Promise.race([
        web.exited,
        new Promise((resolve) =>
          setTimeout(() => {
            resolve('running');
          }, 20_000),
        ),
      ]);
      expect(code).not.toBe('running');
      expect(code).not.toBe(0);
      expect(web.output()).toContain('API_INTERNAL_URL');
      expect(web.output()).not.toContain('evil.example');
    } finally {
      await web.stop();
    }
  });

  test('WEB-37 on SIGTERM an admitted request completes, then the server exits and accepts nothing', async () => {
    const web = await startWebServer(api.port);
    const release = api.holdMe();
    try {
      const earlier = api.traceparents.length;
      const admitted = fetch(`${web.origin}/account`, {
        headers: { connection: 'close' },
      });
      await expect.poll(() => api.traceparents.length).toBeGreaterThan(earlier);
      web.process.kill('SIGTERM');
      const refused = () =>
        fetch(`${web.origin}/healthz/live`).then(
          () => false,
          () => true,
        );
      await expect.poll(refused).toBe(true);
      release();
      expect((await admitted).status).toBe(200);
      await web.exited;
    } finally {
      release();
      await web.stop();
    }
  });

  test('WEB-49 shutdown ends within its deadline, abandoning a request that is still open', async () => {
    test.setTimeout(60_000);
    const web = await startWebServer(api.port);
    const port = Number(new URL(web.origin).port);
    // A request whose headers never finish keeps the server from closing by itself.
    const socket = connect(port, '127.0.0.1');
    await new Promise((resolve) => socket.once('connect', resolve));
    socket.write('GET /account HTTP/1.1\r\nHost: 127.0.0.1\r\n');
    try {
      const started = Date.now();
      web.process.kill('SIGTERM');
      const code = await web.exited;
      expect(code).toBe(1);
      expect(Date.now() - started).toBeLessThan(30_000);
    } finally {
      socket.destroy();
      await web.stop();
    }
  });

  for (const crash of ['reject', 'throw'] as const) {
    test(`WEB-38 an unhandled failure (${crash}) writes one record with its class only and exits nonzero`, async () => {
      const web = await startWebServer(api.port, {
        OFFSCREEN_TEST_CRASH: crash,
      });
      try {
        web.process.kill('SIGUSR2');
        const code = await Promise.race([
          web.exited,
          new Promise((resolve) =>
            setTimeout(() => {
              resolve('running');
            }, 15_000),
          ),
        ]);
        expect(code).not.toBe('running');
        expect(code).not.toBe(0);
        const output = web.output();
        expect(output.match(/SecretFailure/g)).toHaveLength(1);
        expect(output).not.toContain('secret detail');
        expect(output).not.toMatch(/\n\s+at /);
      } finally {
        await web.stop();
      }
    });
  }
});
