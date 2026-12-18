import { createHash } from 'node:crypto';
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { starterTemplatesFormat, type TemplateCatalogue } from './schema.js';

export interface PreparedTemplate {
  readonly key: string;
  readonly version: number;
  readonly digest: string;
  readonly title: string;
  readonly summary: string;
  readonly text: string;
  readonly suggestedProfileKey: string | null;
}

function templateDigest(entry: {
  key: string;
  version: number;
  title: string;
  summary: string;
  bodyByteLength: number;
  bodySha256: string;
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        starterTemplatesFormat,
        entry.key,
        entry.version,
        entry.title,
        entry.summary,
        entry.bodyByteLength,
        entry.bodySha256,
      ]),
    )
    .digest('hex');
}

export function validateTemplates(
  catalogue: TemplateCatalogue,
  files: Map<string, Uint8Array>,
): PreparedTemplate[] {
  return catalogue.templates.map((entry) => {
    const bytes = files.get(entry.file);
    if (!bytes) {
      throw new Error(`Template file is missing: ${entry.file}`);
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        bytes,
      );
    } catch {
      throw new Error(`Template file is not valid UTF-8: ${entry.file}`);
    }
    if (text.length > STORY_LIMITS.directionUnits) {
      throw new Error(
        `Template exceeds ${String(STORY_LIMITS.directionUnits)} UTF-16 units: ${entry.file}`,
      );
    }
    if (text.includes('\u0000')) {
      throw new Error(`Template contains NUL: ${entry.file}`);
    }
    if (text.trim() === '') {
      throw new Error(`Template is blank: ${entry.file}`);
    }
    return {
      key: entry.key,
      version: entry.version,
      digest: templateDigest({
        key: entry.key,
        version: entry.version,
        title: entry.title,
        summary: entry.summary,
        bodyByteLength: bytes.byteLength,
        bodySha256: createHash('sha256').update(bytes).digest('hex'),
      }),
      title: entry.title,
      summary: entry.summary,
      text,
      suggestedProfileKey: entry.suggestedProfileKey ?? null,
    };
  });
}
