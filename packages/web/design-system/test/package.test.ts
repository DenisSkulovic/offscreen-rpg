// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as root from '../src';

const packageRoot = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, packageRoot), 'utf8');
const components = readdirSync(new URL('src/components/', packageRoot)).map(
  (f) => f.replace(/\.tsx$/, ''),
);

function sourceFiles(dir: string): string[] {
  return readdirSync(new URL(dir, packageRoot), {
    withFileTypes: true,
  }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(`${dir}${entry.name}/`)
      : /\.(ts|tsx|css)$/.test(entry.name)
        ? [`${dir}${entry.name}`]
        : [],
  );
}

describe('public surface', () => {
  it.fails(
    'DS-18 exports only named components from a root that is not a client module (not built: usePanelRef)',
    () => {
      const names = Object.keys(root);
      expect(names.length).toBeGreaterThan(0);
      for (const name of names) {
        expect(name, name).toMatch(/^[A-Z]/);
        expect(name, name).not.toMatch(/Variants$/);
      }
      expect(read('src/index.ts')).not.toMatch(/['"]use client['"]/);
      expect(read('src/index.ts')).not.toMatch(/export \*/);
    },
  );

  it('DS-19 families without interaction state are not client modules', () => {
    for (const family of [
      'card',
      'table',
      'label',
      'alert',
      'skeleton',
      'empty',
    ]) {
      expect(read(`src/components/${family}.tsx`), family).not.toMatch(
        /['"]use client['"]/,
      );
    }
  });

  it('DS-38 exposes only the root and the theme stylesheet, as source', () => {
    const manifest = JSON.parse(read('package.json'));
    expect(manifest.exports).toEqual({
      '.': './src/index.ts',
      './theme.css': './src/styles/theme.css',
    });
    expect(manifest.scripts.build).toBeUndefined();
  });

  it('DS-39 source imports nothing outside the package except its declared dependencies', () => {
    const manifest = JSON.parse(read('package.json'));
    const allowed = new Set([
      ...Object.keys(manifest.dependencies),
      ...Object.keys(manifest.peerDependencies),
    ]);
    for (const file of sourceFiles('src/')) {
      const source = read(file);
      const specifiers = [
        ...source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g),
        ...source.matchAll(/@import\s+['"]([^'"]+)['"]/g),
      ].map((m) => m[1]!);
      for (const specifier of specifiers) {
        if (specifier.startsWith('.')) {
          const resolved = new URL(specifier, new URL(file, packageRoot)).href;
          expect(
            resolved.startsWith(new URL('src/', packageRoot).href),
            `${file}: ${specifier}`,
          ).toBe(true);
          continue;
        }
        const name = specifier.startsWith('@')
          ? specifier.split('/').slice(0, 2).join('/')
          : specifier.split('/')[0]!;
        expect(
          allowed.has(name) || name === 'react',
          `${file}: ${specifier}`,
        ).toBe(true);
      }
    }
  });
});

describe('specimens', () => {
  it.fails(
    'DS-36 every component family has a Storybook story (not built: Resizable)',
    () => {
      const stories = new Set(
        readdirSync(new URL('stories/', packageRoot)).map((f) =>
          f.replace(/\.stories\.tsx$/, ''),
        ),
      );
      for (const family of components) {
        expect(stories.has(family), family).toBe(true);
      }
    },
  );
});
