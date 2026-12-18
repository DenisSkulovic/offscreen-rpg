// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as rootLayout from '../../app/layout';
import nextConfig from '../../next.config';

const web = path.resolve(__dirname, '../..');
const webPackages = path.resolve(web, '../../packages/web');

/** Source files under `dir`, without tests. */
function sources(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(ts|tsx|mts|js|mjs)$/.test(file))
    .filter((file) => !/\.(test|spec)\.|node_modules|\.next/.test(file))
    .map((file) => path.join(dir, file));
}

/** Everything Next compiles into the Web server and its browser bundles. */
const compiled = [
  ...sources(path.join(web, 'app')),
  ...sources(path.join(web, 'src')),
  path.join(web, 'next.config.ts'),
  path.join(web, 'instrumentation.ts'),
  ...readdirSync(webPackages).flatMap((name) =>
    sources(path.join(webPackages, name, 'src')),
  ),
];

const pages = readdirSync(path.join(web, 'app'), {
  recursive: true,
  encoding: 'utf8',
}).filter((file) => /(^|\/)page(\.dev)?\.tsx$/.test(file));

describe('host surface', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('WEB-2 has route handlers only for the probes and the report endpoint, and no Server Action', () => {
    const handlers = readdirSync(path.join(web, 'app'), {
      recursive: true,
      encoding: 'utf8',
    }).filter((file) => /(^|\/)route\.(ts|tsx|js)$/.test(file));
    expect(handlers.sort()).toEqual([
      'browser-reports/route.ts',
      'healthz/live/route.ts',
      'healthz/ready/route.ts',
    ]);
    const actions = compiled.filter((file) =>
      /^\s*['"]use server['"]/m.test(readFileSync(file, 'utf8')),
    );
    expect(actions).toEqual([]);
  });

  it('WEB-5 passes no configuration value to browser code', () => {
    const publicVariables = compiled.filter((file) =>
      readFileSync(file, 'utf8').includes('NEXT_PUBLIC_'),
    );
    expect(publicVariables).toEqual([]);
    vi.stubEnv('API_INTERNAL_URL', 'https://127.0.0.1:3101');
    for (const phase of [
      'phase-development-server',
      'phase-production-build',
      'phase-production-server',
    ]) {
      expect(nextConfig(phase).env).toBeUndefined();
    }
  });

  it('WEB-31 the root document is in English', () => {
    const html = rootLayout.default({ children: null });
    expect(html.type).toBe('html');
    expect(
      z.object({ lang: z.string().optional() }).parse(html.props).lang,
    ).toBe('en');
  });

  it('WEB-33 the viewport does not restrict zooming', () => {
    // The layout declares no viewport export; if one appears it must be an object.
    const viewport = z
      .record(z.string(), z.unknown())
      .optional()
      .parse('viewport' in rootLayout ? rootLayout.viewport : undefined);
    expect(viewport?.maximumScale).toBeUndefined();
    expect(viewport?.userScalable).not.toBe(false);
  });

  it('WEB-32 every page has its own title naming Storyhand', () => {
    const template = rootLayout.metadata.title;
    expect(JSON.stringify(template)).toContain('Storyhand');
    const untitled = pages.filter(
      (file) =>
        !/export (const metadata|(async )?function generateMetadata)\b/.test(
          readFileSync(path.join(web, 'app', file), 'utf8'),
        ),
    );
    expect(untitled).toEqual([]);
  });
});
