import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = path.resolve(__dirname, '../..');
const srcRoot = path.join(webRoot, 'src');

const FORBIDDEN =
  /^(server-only|@\/src\/server(\/.*)?|@offscreen\/(db|identity-persistence|story-persistence|outbox|admin|lab-support|application|storyteller|workflows|worker|game-authority-protocol|object-storage|story-engine)(\/.*)?)$/;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const isTestOrFixture = (f: string) =>
  /\.(test|stories)\.(ts|tsx)$/.test(f) ||
  f.includes(`${path.sep}src${path.sep}test${path.sep}`) ||
  f.includes(`${path.sep}.storybook${path.sep}`);

function specifiers(source: string): string[] {
  const re =
    /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[^'"\n;]*?\sfrom\s+)?['"]([^'"]+)['"]/g;
  return [...source.matchAll(re)].map((m) => m[1]!);
}

function resolveLocal(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = path.join(webRoot, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const c of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

const files = [...walk(srcRoot), ...walk(path.join(webRoot, 'app'))].filter(
  (f) => !isTestOrFixture(f),
);
const clientRoots = files.filter((f) =>
  /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*['"]use client['"]/.test(
    fs.readFileSync(f, 'utf8'),
  ),
);

/** Transitive import reachability from a 'use client' root; returns violations. */
function reach(root: string): string[] {
  const seen = new Set<string>();
  const bad: string[] = [];
  const stack = [root];
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of specifiers(fs.readFileSync(file, 'utf8'))) {
      const local = resolveLocal(file, spec);
      const serverLocal =
        local !== null &&
        local.startsWith(path.join(srcRoot, 'server') + path.sep);
      if (FORBIDDEN.test(spec) || serverLocal) {
        bad.push(`${path.relative(webRoot, file)} -> ${spec}`);
      } else if (local && !isTestOrFixture(local)) stack.push(local);
    }
  }
  return bad;
}

describe('web browser boundary', () => {
  it('finds use-client roots', () => {
    expect(clientRoots.length).toBeGreaterThan(10);
  });

  it("no 'use client' root reaches server-only or backend modules", () => {
    const violations = clientRoots.flatMap((r) =>
      reach(r).map((v) => `${path.relative(webRoot, r)}: ${v}`),
    );
    expect(violations).toEqual([]);
  });

  it('keeps allowed pure @offscreen/game leaves and the reach walker discriminates', () => {
    const offending = 'import x from "@/src/server/viewer";';
    expect(specifiers(offending).some((s) => FORBIDDEN.test(s))).toBe(true);
    for (const ok of [
      '@offscreen/game/calendar',
      '@offscreen/game/time',
      '@offscreen/game/offers',
      '@offscreen/story-interface/chamber',
    ]) {
      expect(FORBIDDEN.test(ok)).toBe(false);
    }
  });

  it('browser code issues no raw unversioned protected /api fetch/EventSource', () => {
    const pattern =
      /(?:\bfetch\(|new\s+(?:EventSource|Request)\()\s*[`'"]\/api\/(?!web\/v1\b|auth\b)/;
    const offenders = files
      .filter((f) => !f.includes(`${path.sep}src${path.sep}server${path.sep}`))
      .filter((f) => pattern.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(webRoot, f));
    expect(offenders).toEqual([]);
    expect(pattern.test("fetch('/api/stories')")).toBe(true);
    expect(pattern.test('fetch(`/api/web/v1/stories`)')).toBe(false);
    expect(pattern.test("fetch('/api/auth/sign-in')")).toBe(false);
  });
});
