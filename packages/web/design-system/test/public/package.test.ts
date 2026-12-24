// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as root from '../../src';
import { must } from '../must';

const packageRoot = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, packageRoot), 'utf8');
interface Manifest {
  exports: Record<string, string>;
  scripts: Record<string, string | undefined>;
  dependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
}
function stringRecord(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) {
    throw new Error('package.json: expected an object of strings');
  }
  const record: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== 'string') {
      throw new Error(`package.json: ${key} is not a string`);
    }
    record[key] = entry;
  }
  return record;
}
const parsedManifest: unknown = JSON.parse(read('package.json'));
if (typeof parsedManifest !== 'object' || parsedManifest === null) {
  throw new Error('package.json: expected an object');
}
const manifest: Manifest = {
  exports: stringRecord(Reflect.get(parsedManifest, 'exports')),
  scripts: stringRecord(Reflect.get(parsedManifest, 'scripts')),
  dependencies: stringRecord(Reflect.get(parsedManifest, 'dependencies')),
  peerDependencies: stringRecord(
    Reflect.get(parsedManifest, 'peerDependencies'),
  ),
};
const components = readdirSync(new URL('src/components/', packageRoot))
  .filter((file) => !file.includes('.spec.'))
  .map((f) => f.replace(/\.tsx$/, ''));

function sourceFiles(dir: string): string[] {
  return readdirSync(new URL(dir, packageRoot), {
    withFileTypes: true,
  }).flatMap((entry) => {
    if (entry.isDirectory()) {
      return sourceFiles(`${dir}${entry.name}/`);
    }
    return /\.(ts|tsx|css)$/.test(entry.name) && !entry.name.includes('.spec.')
      ? [`${dir}${entry.name}`]
      : [];
  });
}

describe('public surface', () => {
  it('DS-18 exports only named components, and the one hook with its function, from a root that is not a client module', () => {
    const names = Object.keys(root);
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((name) => !/^[A-Z]/.test(name)).sort()).toEqual([
      'askBeforeLeaving',
      'useLeaveWarning',
    ]);
    for (const name of names) {
      expect(name, name).not.toMatch(/Variants$/);
    }
    expect(read('src/index.ts')).not.toMatch(/['"]use client['"]/);
    expect(read('src/index.ts')).not.toMatch(/export \*/);
  });

  it('DS-19 families without interaction state are not client modules', () => {
    for (const family of [
      'card',
      'alert',
      'skeleton',
      'empty',
      'page',
      'loading',
    ]) {
      expect(read(`src/components/${family}.tsx`), family).not.toMatch(
        /['"]use client['"]/,
      );
    }
  });

  it('DS-38 exposes only the root and the theme stylesheet, as source', () => {
    expect(manifest.exports).toEqual({
      '.': './src/index.ts',
      './theme.css': './src/styles/theme.css',
    });
    expect(manifest.scripts.build).toBeUndefined();
  });

  it('DS-38 declares that only its style sheets act when loaded', () => {
    expect(Reflect.get(parsedManifest, 'sideEffects')).toEqual(['**/*.css']);
  });

  it('DS-39 source imports nothing outside the package except its declared dependencies', () => {
    const allowed = new Set([
      ...Object.keys(manifest.dependencies),
      ...Object.keys(manifest.peerDependencies),
    ]);
    for (const file of sourceFiles('src/')) {
      const source = read(file);
      const specifiers = [
        ...source.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g),
        ...source.matchAll(/@import\s+['"]([^'"]+)['"]/g),
      ].map((m) => must(m[1]));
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
          : must(specifier.split('/')[0]);
        expect(
          allowed.has(name) || name === 'react',
          `${file}: ${specifier}`,
        ).toBe(true);
      }
    }
  });
});

describe('specimens', () => {
  it('DS-36 every component family has a Storybook story', () => {
    const stories = new Set(
      readdirSync(new URL('stories/', packageRoot)).map((f) =>
        f.replace(/\.stories\.tsx$/, ''),
      ),
    );
    // A family split over two files has the one story of its family.
    const splitFamilies: Partial<Record<string, string>> = {
      'combobox-chips': 'combobox',
    };
    for (const file of components) {
      expect(stories.has(splitFamilies[file] ?? file), file).toBe(true);
    }
  });
});
