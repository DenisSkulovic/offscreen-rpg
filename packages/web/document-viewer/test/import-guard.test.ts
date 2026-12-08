import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = join(import.meta.dirname, '../src');

const FORBIDDEN_IMPORT_PATTERNS: RegExp[] = [
  /\bfrom\s+['"][^'"]*react-query[^'"]*['"]/,
  /\bfrom\s+['"][^'"]*\bfetch\b[^'"]*['"]/i,
  /\bfrom\s+['"][^'"]*session[^'"]*['"]/i,
  /\bfrom\s+['"][^'"]*\/role(?:\/|['"])/i,
  /\bimport\s*\(\s*['"][^'"]*(?:react-query|session)[^'"]*['"]\s*\)/,
];

function collectSourceFiles(directory: string): string[] {
  const entries = readdirSync(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
      continue;
    }
    if (/\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('document-viewer import guard', () => {
  it('does not import fetch, query, session, or role modules', () => {
    const violations: string[] = [];
    for (const filePath of collectSourceFiles(SRC_ROOT)) {
      const source = readFileSync(filePath, 'utf8');
      for (const pattern of FORBIDDEN_IMPORT_PATTERNS) {
        if (pattern.test(source)) {
          violations.push(`${filePath}: ${pattern}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
