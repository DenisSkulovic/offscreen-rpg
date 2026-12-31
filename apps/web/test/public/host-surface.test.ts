// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const web = path.resolve(__dirname, '../..');
const webPackages = path.resolve(web, '../../packages/web');
const app = path.join(web, 'app');

/** Source files under `dir`, without tests. */
function sources(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(ts|tsx|mts|js|mjs)$/.test(file))
    .filter((file) => !/\.(test|spec)\.|node_modules|\.next/.test(file))
    .map((file) => path.join(dir, file));
}

/** Everything Next compiles into the Web server and its browser bundles. */
const compiled = [
  ...sources(app),
  ...sources(path.join(web, 'src')),
  path.join(web, 'next.config.ts'),
  path.join(web, 'instrumentation.ts'),
  path.join(web, 'instrumentation-node.ts'),
  path.join(web, 'proxy.ts'),
  ...readdirSync(webPackages).flatMap((name) =>
    sources(path.join(webPackages, name, 'src')),
  ),
];

const pages = readdirSync(app, { recursive: true, encoding: 'utf8' }).filter(
  (file) => /(^|\/)page(\.dev)?\.tsx$/.test(file),
);

const privatePages = ['(authenticated)', '(control)'].flatMap((group) =>
  readdirSync(path.join(app, group), { recursive: true, encoding: 'utf8' })
    .filter((file) => path.basename(file) === 'page.tsx')
    .map((file) => path.join(group, file)),
);

/** The folders whose layout puts a header around its pages: every layout but the root's. */
const headerLayouts = readdirSync(app, { recursive: true, encoding: 'utf8' })
  .filter((file) => path.basename(file) === 'layout.tsx')
  .map((file) => path.dirname(file))
  .filter((folder) => folder !== '.');

describe('host surface', () => {
  it('WEB-2 has route handlers only for the probes and the report endpoint, and no Server Action', () => {
    const handlers = readdirSync(app, {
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
  });

  // A title written in the route file is the same for everyone, so it holds nothing private.
  it('WEB-32 every page has its own title, a fixed text', () => {
    const titles = pages.map(
      (file) =>
        /export const metadata: Metadata = \{\s*title: (?:\{ absolute: )?'([^']+)'/.exec(
          readFileSync(path.join(app, file), 'utf8'),
        )?.[1] ?? `${file} has no fixed title`,
    );
    expect(titles.filter((title) => title.endsWith('no fixed title'))).toEqual(
      [],
    );
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('WEB-66 WEB-68 every layout with a header has its own loading and error page', () => {
    expect(headerLayouts).toHaveLength(2);
    const missing = headerLayouts.flatMap((folder) =>
      ['loading.tsx', 'error.tsx']
        .map((name) => path.join(folder, name))
        .filter((file) => !existsSync(path.join(app, file))),
    );
    expect(missing).toEqual([]);
  });

  // Next shows a loading page again only when the part of the address below its folder changes.
  it('WEB-66 a folder with a page and further pages below it has its own loading page', () => {
    const folders = privatePages.map((file) => path.dirname(file));
    const silent = folders
      .filter((folder) =>
        folders.some((other) => other.startsWith(`${folder}/`)),
      )
      .filter((folder) => !existsSync(path.join(app, folder, 'loading.tsx')));
    expect(silent).toEqual([]);
  });

  // The layout is not re-rendered on soft navigation; only the page's own check sees a new session.
  it.each(privatePages)('WEB-14 %s confirms its session identity', (file) => {
    expect(readFileSync(path.join(app, file), 'utf8')).toContain(
      '<PageIdentity ownerTag={ownerTag}>',
    );
  });
});
