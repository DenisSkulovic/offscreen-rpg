// How much JavaScript the build makes each route load first.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { z } from 'zod';

/** The most JavaScript each route may load first, in kB (1000 bytes) of gzip. */
const LIMITS: Record<string, number> = {
  '/': 172,
  '/_not-found': 172,
  '/sign-in': 190,
  '/restore-account': 236,
  '/account': 203,
  '/account/billing': 232,
  '/home': 240,
  '/stories': 237,
  '/stories/new': 276,
  '/stories/starts/[clientKey]': 244,
  '/stories/[storyId]': 246,
  '/stories/[storyId]/archive': 337,
  '/stories/[storyId]/history': 236,
  '/stories/[storyId]/history/[sequence]': 238,
  '/control': 266,
  '/control/[userId]': 275,
};

const web = path.resolve(__dirname, '../..');
const statsSchema = z.array(
  z.object({ route: z.string(), firstLoadChunkPaths: z.array(z.string()) }),
);

/** The first chunks of each route in the build; Next writes the file at the end of a build. */
function builtRoutes() {
  // Only Turborepo sets it, and it has built these sources before it starts this suite.
  if (!process.env.TURBO_HASH) {
    throw new Error(
      'The build in .next may be missing or old. Run `pnpm test:integration --filter=@offscreen/web`, which builds first.',
    );
  }
  const file = path.join(web, '.next/diagnostics/route-bundle-stats.json');
  return statsSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

function weigher() {
  const known = new Map<string, number>();
  return (chunk: string) => {
    const size =
      known.get(chunk) ??
      gzipSync(readFileSync(path.join(web, chunk))).length / 1000;
    known.set(chunk, size);
    return size;
  };
}

const ADVICE =
  'Find what was added with `next analyze` in apps/web: a new dependency, a second copy of a library, or a part that could load later. Raise the limit only when the page needs the code, and say why in the commit.';

test('WEB-71 the first JavaScript of a route is within its limit', () => {
  const weigh = weigher();
  const tooHeavy = builtRoutes().flatMap(({ route, firstLoadChunkPaths }) => {
    const limit = LIMITS[route];
    const size = firstLoadChunkPaths.map(weigh).reduce((a, b) => a + b, 0);
    return limit !== undefined && size > limit
      ? [`${route}: ${size.toFixed(1)} kB, limit ${String(limit)} kB`]
      : [];
  });
  expect(tooHeavy, ADVICE).toEqual([]);
});

test('WEB-71 every route has a limit, and no limit is left without a route', () => {
  expect(
    Object.keys(LIMITS).sort(),
    'Give a new route a limit 5 to 8 percent above its size, and remove the limit of a route that is gone.',
  ).toEqual(
    builtRoutes()
      .map(({ route }) => route)
      .sort(),
  );
});

/** Zod names itself once in each copy of its code, in the value it gives the Standard Schema. */
const ZOD = /vendor:\s*["']zod["']/g;

test('WEB-71 the first JavaScript of a route holds at most one copy of Zod', () => {
  const copies = builtRoutes().map(({ route, firstLoadChunkPaths }) => ({
    route,
    zods: firstLoadChunkPaths.flatMap(
      (chunk) => readFileSync(path.join(web, chunk), 'utf8').match(ZOD) ?? [],
    ).length,
  }));
  expect(
    copies.some(({ zods }) => zods === 1),
    'No route shows Zod: look for how Zod now names itself.',
  ).toBe(true);
  expect(
    copies.filter(({ zods }) => zods > 1),
    'Something the browser imports reaches Zod with `require`: is each package it imports an ES module?',
  ).toEqual([]);
});
