// Reads the tracked Markdown pages under docs/ as parsed trees, for the specification tests.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Code, InlineCode, Root, RootContent } from 'mdast';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { z } from 'zod';

export const ROOT = path.resolve(import.meta.dirname, '../..');

const parser = unified().use(remarkParse).use(remarkGfm);
type Node = Root | RootContent;
type Page = Readonly<{ source: string; tree: Root }>;

/** Tracked files under `prefix` (repository-relative paths). */
export function trackedFiles(prefix = 'docs/'): string[] {
  return execFileSync('git', ['ls-files', '--', prefix], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
}

/** Tracked Markdown pages under `prefix`, routers included. */
export function pages(prefix = 'docs/'): string[] {
  return trackedFiles(prefix).filter(
    (file) => file.endsWith('.md') && !file.startsWith('docs/test/'),
  );
}

export const isRouter = (page: string): boolean =>
  path.basename(page) === 'README.md';

const cache = new Map<string, Page>();

export function read(page: string): Page {
  const known = cache.get(page);
  if (known) {
    return known;
  }
  const source = readFileSync(path.join(ROOT, page), 'utf8');
  const parsed = { source, tree: parser.parse(source) };
  cache.set(page, parsed);
  return parsed;
}

function* walk(node: Node): Generator<Node, void> {
  yield node;
  if ('children' in node) {
    for (const child of node.children) {
      yield* walk(child);
    }
  }
}

/** The Markdown source of a block of the page. */
export const sourceOf = (page: string, { position }: RootContent): string =>
  read(page).source.slice(position?.start.offset, position?.end.offset);

/** The Markdown source of the first block after the page's H1. */
export function openingLine(page: string): string {
  const blocks = read(page).tree.children;
  const titleIndex = blocks.findIndex(
    (node) => node.type === 'heading' && node.depth === 1,
  );
  const opening = blocks[titleIndex + 1];
  return opening ? sourceOf(page, opening) : '';
}

/** The last non-empty line of the page. */
export function lastLine(page: string): string {
  return read(page).source.trimEnd().split('\n').at(-1) ?? '';
}

export const plainText = (node: Node): string =>
  [...walk(node)]
    .map((child) =>
      child.type === 'text' || child.type === 'inlineCode' ? child.value : '',
    )
    .join('');

/** The text of every heading of the given depth, in order. */
export function headings(page: string, depth = 2): string[] {
  return read(page)
    .tree.children.filter(
      (node) => node.type === 'heading' && node.depth === depth,
    )
    .map(plainText);
}

/** The top-level blocks between the H2 named `title` and the next H2. */
export function section(page: string, title: string): RootContent[] {
  const blocks = read(page).tree.children;
  const start = blocks.findIndex(
    (node) =>
      node.type === 'heading' && node.depth === 2 && plainText(node) === title,
  );
  if (start === -1) {
    return [];
  }
  const end = blocks.findIndex(
    (node, index) =>
      index > start && node.type === 'heading' && node.depth <= 2,
  );
  return blocks.slice(start + 1, end === -1 ? undefined : end);
}

/** Every link URL in the given nodes (default: the whole page). */
export function linkUrls(
  page: string,
  nodes: readonly Node[] = [read(page).tree],
): string[] {
  return nodes
    .flatMap((node) => [...walk(node)])
    .filter((node) => node.type === 'link' || node.type === 'definition')
    .map((node) => node.url);
}

/** Repository-relative Markdown pages that the given links reach (anchors dropped, folders resolved to README.md). */
export function linkedPages(page: string, nodes?: readonly Node[]): string[] {
  return linkUrls(page, nodes)
    .map((url) => url.replace(/#.*$/s, ''))
    .filter((url) => url && !/^[a-z]+:/i.test(url))
    .map((url) =>
      path.posix.join(path.posix.dirname(page), decodeURIComponent(url)),
    )
    .map((target) =>
      target.endsWith('.md') ? target : path.posix.join(target, 'README.md'),
    )
    .filter((target) => existsSync(path.join(ROOT, target)));
}

/** Every fenced code block of the page. */
export const codeBlocks = (page: string): Code[] =>
  [...walk(read(page).tree)].filter((node) => node.type === 'code');

/** Every inline code span of the page. */
export const inlineCode = (page: string): InlineCode[] =>
  [...walk(read(page).tree)].filter((node) => node.type === 'inlineCode');

/** What remark reports about the links and anchors of the given files and folders. */
export function brokenLinks(...targets: readonly string[]): string {
  const { status, stderr } = spawnSync(
    path.join(ROOT, 'node_modules/.bin/remark'),
    [
      ...targets,
      ...['--frail', '--quiet', '--no-stdout', '--no-color'],
      // Its own settings: without a settings file remark would check nothing and pass.
      ...['--no-config', '--use', 'remark-gfm', '--use', 'remark-frontmatter'],
      ...['--use', 'remark-validate-links=repository:false'],
    ],
    { cwd: ROOT, encoding: 'utf8' },
  );
  return status === 0 ? '' : `remark ended with ${String(status)}: ${stderr}`;
}

const PNPM_COMMANDS = new Set(
  'add audit config create dlx env exec fetch i import init install licenses link list ls outdated patch prune rebuild remove rm setup store unlink up update why'.split(
    ' ',
  ),
);
const PNPM_CALL = /(?:^|[\s;&|(`])pnpm\s+(?:run\s+)?([^\s;&|)`]+)/gm;

/** Every `pnpm <name>` in the pages' code that is neither a root script nor a pnpm command. */
export function missingScripts(among: readonly string[]): string[] {
  const { scripts } = z
    .object({ scripts: z.record(z.string(), z.string()).default({}) })
    .parse(JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')));
  return among.flatMap((page) =>
    [...codeBlocks(page), ...inlineCode(page)]
      .flatMap(({ value }) => [...value.matchAll(PNPM_CALL)])
      .map(([, name = '']) => name)
      .filter(
        (name) =>
          !name.startsWith('-') &&
          !PNPM_COMMANDS.has(name) &&
          !(name in scripts),
      )
      .map((name) => `${page}: pnpm ${name}`),
  );
}
