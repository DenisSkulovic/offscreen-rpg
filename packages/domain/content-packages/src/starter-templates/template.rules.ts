import { STORY_LIMITS } from '@offscreen/stories/schemas';
import type { TemplateCatalogue } from './template-catalogue.schema.js';

export interface PreparedTemplate {
  readonly key: string;
  readonly title: string;
  readonly summary: string;
  readonly text: string;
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
      title: entry.title,
      summary: entry.summary,
      text,
    };
  });
}
