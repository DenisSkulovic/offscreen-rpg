// Reads the tracked Markdown pages under docs/ as parsed trees, for the specification tests.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';

export const ROOT = path.resolve(fileURLToPath(import.meta.url), '../../..');

const parser = unified().use(remarkParse).use(remarkGfm);

/** Tracked files under `prefix` (repository-relative paths). */
export function trackedFiles(prefix = 'docs/') {
  return execFileSync('git', ['ls-files', '--', prefix], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
}

/** Tracked Markdown pages under `prefix`, routers included. */
export function pages(prefix = 'docs/') {
  return trackedFiles(prefix).filter(
    (file) => file.endsWith('.md') && !file.startsWith('docs/test/'),
  );
}

export const isRouter = (page) => path.basename(page) === 'README.md';

const cache = new Map();

export function read(page) {
  if (!cache.has(page)) {
    const source = readFileSync(path.join(ROOT, page), 'utf8');
    cache.set(page, { source, tree: parser.parse(source) });
  }
  return cache.get(page);
}

function* walk(node) {
  yield node;
  for (const child of node.children ?? []) yield* walk(child);
}

const sourceOf = (page, node) =>
  read(page).source.slice(node.position.start.offset, node.position.end.offset);

/** The Markdown source of the first block after the page's H1. */
export function openingLine(page) {
  const blocks = read(page).tree.children;
  const titleIndex = blocks.findIndex(
    (node) => node.type === 'heading' && node.depth === 1,
  );
  const opening = blocks[titleIndex + 1];
  return opening ? sourceOf(page, opening) : '';
}

/** The last non-empty line of the page. */
export function lastLine(page) {
  return read(page).source.trimEnd().split('\n').at(-1);
}

export const plainText = (node) =>
  [...walk(node)]
    .filter((child) => child.type === 'text' || child.type === 'inlineCode')
    .map((child) => child.value)
    .join('');

/** The text of every heading of the given depth, in order. */
export function headings(page, depth = 2) {
  return read(page)
    .tree.children.filter(
      (node) => node.type === 'heading' && node.depth === depth,
    )
    .map(plainText);
}

/** The top-level blocks between the H2 named `title` and the next H2. */
export function section(page, title) {
  const blocks = read(page).tree.children;
  const start = blocks.findIndex(
    (node) =>
      node.type === 'heading' && node.depth === 2 && plainText(node) === title,
  );
  if (start === -1) return [];
  const end = blocks.findIndex(
    (node, index) =>
      index > start && node.type === 'heading' && node.depth <= 2,
  );
  return blocks.slice(start + 1, end === -1 ? undefined : end);
}

/** Every link URL in the given nodes (default: the whole page). */
export function linkUrls(page, nodes = [read(page).tree]) {
  return nodes
    .flatMap((node) => [...walk(node)])
    .filter((node) => node.type === 'link' || node.type === 'definition')
    .map((node) => node.url);
}

/** Repository-relative Markdown pages that the given links reach (anchors dropped, folders resolved to README.md). */
export function linkedPages(page, nodes) {
  return linkUrls(page, nodes)
    .map((url) => url.split('#')[0])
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
export function codeBlocks(page) {
  return [...walk(read(page).tree)].filter((node) => node.type === 'code');
}

/** Every inline code span of the page. */
export function inlineCode(page) {
  return [...walk(read(page).tree)].filter(
    (node) => node.type === 'inlineCode',
  );
}
