// @vitest-environment node
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findRouteTemplate } from './routes';

/** The routes the app directory defines: every page and route handler, route groups removed. */
function appRoutes(directory: string, prefix = ''): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const segment = /^\(.*\)$/.test(entry.name) ? '' : `/${entry.name}`;
      found.push(...appRoutes(full, prefix + segment));
    } else if (/^(page(\.dev)?\.tsx|route\.ts)$/.test(entry.name)) {
      found.push(prefix === '' ? '/' : prefix);
    }
  }
  return found;
}

describe('route templates', () => {
  it.each(appRoutes(path.resolve(__dirname, '../../app')))(
    'WEB-40 the route %s the app defines is named by its own template',
    (route) => {
      expect(findRouteTemplate(route)).toBe(route);
    },
  );

  it.each([
    ['/', '/'],
    ['/stories', '/stories'],
    ['/stories/new', '/stories/new'],
    ['/stories/0b9e3c4f', '/stories/[storyId]'],
    ['/stories/starts/abc', '/stories/starts/[clientKey]'],
    ['/stories/abc/history/12', '/stories/[storyId]/history/[sequence]'],
    ['/control/u1', '/control/[userId]'],
    ['/stories/abc/', '/stories/[storyId]'],
  ])('WEB-40 %s is reported as %s', (pathname, template) => {
    expect(findRouteTemplate(pathname)).toBe(template);
  });

  it.each(['/nowhere', '/stories/a/b/c/d/e', '/_next/static/x.js'])(
    'WEB-47 %s, which no route defines, has no template',
    (pathname) => {
      expect(findRouteTemplate(pathname)).toBeUndefined();
    },
  );
});
