import { createHash } from 'node:crypto';

export const sha256 = (value: string | Uint8Array): string =>
  createHash('sha256').update(value).digest('hex');

/** The template digest as CPK-13 words it, computed without the code under test. */
export const templateDigestOf = (
  key: string,
  version: number,
  title: string,
  summary: string,
  body: string,
): string =>
  sha256(
    JSON.stringify([
      'offscreen.starter-templates.v1',
      key,
      version,
      title,
      summary,
      Buffer.byteLength(body),
      sha256(body),
    ]),
  );

export const catalogueEntry = (key: string) => ({
  key,
  version: 1,
  title: `Title ${key}`,
  summary: `Summary ${key}`,
  file: `${key}.md`,
});

export const catalogueOf = (...entries: readonly object[]) => ({
  format: 'offscreen.starter-templates.v1',
  templates: entries,
});

export const inventoryEntry = (fields: object = {}) => ({
  kind: 'template' as const,
  key: 'tide',
  version: 1,
  digest: 'a'.repeat(64),
  listed: true,
  ...fields,
});

export const inventoryOf = <Entry extends object>(
  ...entries: readonly Entry[]
) => ({
  format: 'offscreen.starter-releases.v1' as const,
  entries: [...entries],
});
