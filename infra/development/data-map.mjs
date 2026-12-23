// The maps of `pnpm dev:data map` (DEV-24): one of every table and one for each area, drawn by Liam ERD from
// what tbls read in the running database. `node data-map.mjs <port>` takes that on stdin. The pages live in a
// temporary folder that goes when the command stops.
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const VIEWER = '@liam-hq/cli@0.7.24';

/** What each area holds, and its tables: a full name, or the start of one ending in `*`. */
const AREAS = {
  accounts: {
    about: 'Who can sign in, and their sessions',
    tables: ['user', 'account', 'session', 'verification', 'rate_limit'],
  },
  stories: {
    about: 'Stories, their steps, passages and choices',
    tables: ['story', 'story_*'],
  },
  storyteller: {
    about: 'Storyteller profiles and writing skills',
    tables: ['storyteller_*', 'skill_*'],
  },
  collections: {
    about: 'Library collections, documents and their versions',
    tables: ['document_collection', 'collection_*'],
  },
  texts: {
    about: 'The stored text the others point to',
    tables: ['text_scope', 'stored_text'],
  },
  usage: {
    about: 'Allowances, spending and settlement',
    tables: ['usage_*'],
  },
  models: {
    about: 'Calls to AI models, and image jobs',
    tables: ['model_*'],
  },
  billing: {
    about: 'Customers, subscriptions, invoices and account features',
    tables: ['billing_*', 'entitlement_*'],
  },
  admin: { about: 'The record of operator access', tables: ['admin.*'] },
};

const matches = (name, pattern) =>
  pattern.endsWith('*')
    ? name.startsWith(pattern.slice(0, -1))
    : name === pattern;

const targetOf = (constraint) =>
  constraint.type === 'FOREIGN KEY' ? constraint.targetTableName : undefined;

/** Table names as they are written in queries: the public schema goes, any other stays. */
export function withoutPublic(text) {
  return text.replaceAll(/(["\s])public\./g, '$1');
}

/** The map of all tables, one map for each area that has any, and the tables of no area. */
export function areaMaps(schema) {
  const names = Object.keys(schema.tables);
  const maps = [
    {
      area: 'all',
      about: 'Every table',
      own: names.length,
      shown: names.length,
      schema,
    },
  ];
  const placed = new Set();
  for (const [area, { about, tables }] of Object.entries(AREAS)) {
    const own = names.filter((name) =>
      tables.some((pattern) => matches(name, pattern)),
    );
    if (own.length === 0) continue;
    for (const name of own) placed.add(name);
    const part = partOf(schema, own);
    maps.push({
      area,
      about,
      own: own.length,
      shown: Object.keys(part.tables).length,
      schema: part,
    });
  }
  return { maps, unplaced: names.filter((name) => !placed.has(name)) };
}

/** The named tables and the ones they point to, without lines to a table that is not shown. */
function partOf(schema, own) {
  const constraintsOf = (name) =>
    Object.entries(schema.tables[name].constraints);
  const shown = new Set([
    ...own,
    ...own.flatMap((name) =>
      constraintsOf(name).flatMap(([, constraint]) => {
        const target = targetOf(constraint);
        return target !== undefined && target in schema.tables ? [target] : [];
      }),
    ),
  ]);
  const tables = [...shown].map((name) => {
    const constraints = constraintsOf(name).filter(([, constraint]) => {
      const target = targetOf(constraint);
      return target === undefined || shown.has(target);
    });
    return [
      name,
      { ...schema.tables[name], constraints: Object.fromEntries(constraints) },
    ];
  });
  return { ...schema, tables: Object.fromEntries(tables) };
}

function indexPage(maps) {
  const cards = maps.map(({ area, about, own, shown }) => {
    const others =
      shown > own ? `, plus ${String(shown - own)} they point to` : '';
    return `<a href="/${area}/index.html"><b>${area}</b><span>${about}. Tables: ${String(own)}${others}</span></a>`;
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Database map</title>
<style>:root{color-scheme:light dark}body{font:16px system-ui;max-width:900px;margin:48px auto;padding:0 20px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px}
a{color:inherit;text-decoration:none;border:1px solid GrayText;border-radius:8px;padding:16px;display:grid;gap:6px;align-content:start}
a:hover,a:focus-visible{border-color:LinkText}b{text-transform:capitalize}span{font-size:14px}</style>
<h1>Database map</h1><main>${cards.join('')}</main></html>`;
}

function build(folder, read) {
  const tables = join(folder, 'tables.json');
  const drawn = join(folder, 'drawn');
  const site = join(folder, 'site');
  writeFileSync(tables, withoutPublic(read));
  execFileSync(
    'pnpm',
    // prettier-ignore
    ['dlx', VIEWER, 'erd', 'build', '--format', 'tbls', '--input', tables, '--output-dir', drawn],
    { cwd: folder, stdio: ['ignore', 'ignore', 'inherit'] },
  );
  const { maps, unplaced } = areaMaps(
    JSON.parse(readFileSync(join(drawn, 'schema.json'), 'utf8')),
  );
  mkdirSync(site);
  for (const { area, schema } of maps) {
    cpSync(drawn, join(site, area), { recursive: true });
    writeFileSync(join(site, area, 'schema.json'), JSON.stringify(schema));
  }
  writeFileSync(join(site, 'index.html'), indexPage(maps));
  return { site, count: maps[0].own, unplaced };
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serve(site, port) {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://127.0.0.1');
    let file = resolve(site, `.${pathname}`);
    if (pathname.endsWith('/')) file = join(file, 'index.html');
    const found =
      file.startsWith(site + sep) &&
      existsSync(file) &&
      statSync(file).isFile();
    if (!found) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    createReadStream(file).pipe(response);
  });
  server.on('error', (error) => {
    console.error(`dev data: port ${port} cannot be used (${error.code})`);
    process.exitCode = 1;
  });
  server.listen(Number(port), '127.0.0.1', () => {
    console.log(`dev data: http://127.0.0.1:${port} (Ctrl-C stops it)`);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = mkdtempSync(join(tmpdir(), 'offscreen-data-map-'));
  process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
    process.on(signal, () => process.exit(0));
  const { site, count, unplaced } = build(folder, readFileSync(0, 'utf8'));
  console.log(`dev data: ${String(count)} tables drawn`);
  if (unplaced.length > 0)
    console.log(
      `dev data: in no area of data-map.mjs, so only in the map of all: ${unplaced.join(', ')}`,
    );
  serve(site, process.argv[2]);
}
