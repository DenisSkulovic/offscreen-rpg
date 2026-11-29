import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  chamberDeniedHandlers,
  emptyStoriesHandlers,
  storyOwnerTag,
} from './msw/handlers';
import { playerTag, staffTag } from '@/src/test/web-owner-fixture';
import { allocateIsolatedQueryClients } from './decorators/query-isolation';

const storiesRoot = path.resolve(__dirname);

function listWorkbenchSources(): string[] {
  return readdirSync(storiesRoot, { withFileTypes: true })
    .flatMap((entry) => {
      if (entry.isDirectory()) {
        return readdirSync(path.join(storiesRoot, entry.name), {
          withFileTypes: true,
        }).map((child) => path.join(storiesRoot, entry.name, child.name));
      }
      return [path.join(storiesRoot, entry.name)];
    })
    .filter(
      (file) =>
        (file.endsWith('.stories.tsx') ||
          file.includes(`${path.sep}presenters${path.sep}`) ||
          file.includes(`${path.sep}msw${path.sep}`) ||
          file.includes(`${path.sep}decorators${path.sep}`) ||
          file.includes(`${path.sep}stubs${path.sep}`)) &&
        !file.endsWith('.test.ts') &&
        !file.endsWith('.test.tsx'),
    );
}

describe('Storybook isolation (W18)', () => {
  it('allocates distinct QueryClients per story (negative: no shared cache)', () => {
    const clients = allocateIsolatedQueryClients(3);
    expect(clients).toHaveLength(3);
    expect(clients[0]).not.toBe(clients[1]);
    expect(clients[1]).not.toBe(clients[2]);
    expect(clients[0]?.getDefaultOptions()).toEqual(
      clients[1]?.getDefaultOptions(),
    );
  });

  it('keeps story modules free of live Nest/proxy hosts and provider spend seams', () => {
    // Patterns as strings so this test file is not a self-hit.
    const banned = [
      'API_PROXY_ORIGIN',
      '127.0.0.1:3001',
      'openai.com',
      'anthropic.com',
      'api.openai',
      'createStoryteller',
    ];
    const sources = listWorkbenchSources();
    expect(sources.some((file) => file.endsWith('.stories.tsx'))).toBe(true);

    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      for (const needle of banned) {
        expect(
          text.includes(needle),
          `${path.relative(storiesRoot, file)} contained ${needle}`,
        ).toBe(false);
      }
      expect(text, path.relative(storiesRoot, file)).not.toMatch(
        /sk-[a-zA-Z0-9]{8,}/,
      );
    }
  });
});

describe('Guarded v1 mock surface (NEXT-E1-15 T02)', () => {
  const server = setupServer(...emptyStoriesHandlers, ...chamberDeniedHandlers);
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterAll(() => server.close());

  const call = (path: string, tag: string | null, method = 'GET') =>
    fetch(`${globalThis.location?.origin ?? 'http://localhost'}${path}`, {
      method,
      headers: tag === null ? {} : { 'X-Offscreen-Owner': tag },
    });

  it('marks success with protocol and the matching owner tag', async () => {
    const res = await call('/api/web/v1/stories', storyOwnerTag);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Offscreen-Web-Protocol')).toBe('1');
    expect(res.headers.get('X-Offscreen-Owner')).toBe(playerTag());
  });

  it('refuses a wrong or absent owner tag with the marker and no owner echo (negative)', async () => {
    for (const tag of [staffTag(), null]) {
      const res = await call('/api/web/v1/stories', tag);
      expect(res.status).toBe(409);
      expect(res.headers.get('X-Offscreen-Web-Protocol')).toBe('1');
      expect(res.headers.get('X-Offscreen-Owner')).toBeNull();
    }
  });

  it('serves the Chamber denial on PUT v1 and rejects the old POST and legacy paths (negative)', async () => {
    const put = await call('/api/web/v1/stories/s1/chamber', storyOwnerTag, 'PUT');
    expect(put.status).toBe(404);
    expect(put.headers.get('X-Offscreen-Web-Protocol')).toBe('1');
    expect(put.headers.get('X-Offscreen-Owner')).toBeNull();
    await expect(
      call('/api/web/v1/stories/s1/chamber', storyOwnerTag, 'POST'),
    ).rejects.toThrow();
    await expect(call('/api/stories', storyOwnerTag)).rejects.toThrow();
  });

  it('keeps workbench mocks off legacy protected paths', () => {
    for (const file of listWorkbenchSources()) {
      const text = readFileSync(file, 'utf8');
      expect(text, path.relative(storiesRoot, file)).not.toMatch(
        /['"`]\/api\/(?!web\/v1)(stories|drafts|chamber-tools)/,
      );
    }
  });
});
