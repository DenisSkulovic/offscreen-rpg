import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { builtinModules } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const dist = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../dist',
);
const builtins = new Set(builtinModules.map((m) => m.replace(/^node:/, '')));
const forbiddenFiles = [
  'tools/',
  'skills/',
  'composition/assemble.js',
  'composition/bindings.js',
  'composition/index.js',
];

function listJs(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory()
      ? listJs(full)
      : full.endsWith('.js')
        ? [full]
        : [];
  });
}

function specifiers(file) {
  const src = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const found = [];
  const patterns = [
    /\b(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of src.matchAll(re)) found.push(m[1]);
  return found;
}

function closure() {
  const queue = listJs(path.join(dist, 'turn'));
  const seen = new Set();
  const external = [];
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of specifiers(file)) {
      if (spec.startsWith('.'))
        queue.push(path.resolve(path.dirname(file), spec));
      else external.push({ file, spec });
    }
  }
  return { files: [...seen], external };
}

test('turn closure has no Node built-ins and no heavy runtime dependencies', () => {
  const { files, external } = closure();
  assert.ok(files.some((f) => f.endsWith(path.join('turn', 'index.js'))));
  for (const { file, spec } of external) {
    const bare = spec.replace(/^node:/, '').split('/')[0];
    assert.ok(
      !spec.startsWith('node:') && !builtins.has(bare),
      `${file} imports Node built-in ${spec}`,
    );
    assert.ok(
      !/^(ai|zod|yaml)(\/|$)/.test(spec) &&
        !spec.startsWith('@temporalio/') &&
        !spec.startsWith('@mastra/'),
      `${file} imports ${spec} at runtime`,
    );
  }
});

test('turn closure never reaches Node-side tools, skills or composition modules', () => {
  const { files } = closure();
  for (const file of files) {
    const rel = path.relative(dist, file).split(path.sep).join('/');
    for (const bad of forbiddenFiles) {
      assert.ok(
        !rel.startsWith(bad) && rel !== bad,
        `closure reaches dist/${rel}`,
      );
    }
  }
});

test('specifier scanner detects runtime imports and ignores comments', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'turn-closure-'));
  const probe = path.join(dir, 'probe.js');
  writeFileSync(
    probe,
    "import fs from 'node:fs';\nexport { a } from './a.js';\nconst z = await import('zod');\n// import 'yaml';\n",
  );
  assert.deepEqual(specifiers(probe).sort(), ['./a.js', 'node:fs', 'zod']);
});
