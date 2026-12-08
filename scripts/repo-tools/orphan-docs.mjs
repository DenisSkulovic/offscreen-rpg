// Fails when a page under docs/ cannot be reached by following links from docs/README.md.
// Broken links and anchors are checked separately by remark-validate-links.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';

const START = 'docs/README.md';
const parser = unified().use(remarkParse).use(remarkGfm);

function* linkTargets(node) {
  if (node.type === 'link' || node.type === 'definition') yield node.url;
  for (const child of node.children ?? []) yield* linkTargets(child);
}

function linkedPages(page) {
  return [...linkTargets(parser.parse(readFileSync(page, 'utf8')))]
    .map((url) => url.split('#')[0])
    .filter((url) => url && !/^[a-z]+:/i.test(url))
    .map((url) => path.join(path.dirname(page), decodeURIComponent(url)))
    .map((target) =>
      target.endsWith('.md') ? target : path.join(target, 'README.md'),
    )
    .filter((target) => target.startsWith('docs/') && existsSync(target));
}

const reached = new Set([START]);
for (const page of reached) {
  for (const target of linkedPages(page)) reached.add(target);
}

const orphans = execFileSync('git', ['ls-files', 'docs/*.md'], {
  encoding: 'utf8',
})
  .split('\n')
  .filter((page) => page && !reached.has(page))
  // The owner's personal notes are not part of the documentation tree.
  .filter((page) => !page.startsWith('docs/Denis_stuff_dont_delete/'));

for (const page of orphans) console.error(`No link route to ${page}`);
console.log(`${reached.size} docs pages reachable, ${orphans.length} orphaned`);
process.exitCode = orphans.length ? 1 : 0;
