import { STORY_LIMITS } from '@offscreen/stories/schemas';
import type { TemplateCatalogue } from './template-catalogue.schema.js';

interface PreparedDocument {
  readonly path: string;
  readonly text: string;
}

export interface PreparedTemplate {
  readonly key: string;
  readonly title: string;
  readonly summary: string;
  readonly text: string;
  readonly storyteller?: string | undefined;
  readonly setup?:
    | {
        readonly documents: readonly PreparedDocument[];
        readonly atHand: readonly string[];
      }
    | undefined;
}

/** The words of one file: UTF-8, not blank and without NUL (CPK-7). */
function readText(files: Map<string, Uint8Array>, file: string): string {
  const bytes = files.get(file);
  if (!bytes) {
    throw new Error(`Template file is missing: ${file}`);
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new Error(`Template file is not valid UTF-8: ${file}`);
  }
  if (text.includes('\u0000')) {
    throw new Error(`Template contains NUL: ${file}`);
  }
  if (text.trim() === '') {
    throw new Error(`Template is blank: ${file}`);
  }
  return text;
}

/** `files` holds each prompt by its file name and each document of a setup by `<key>/<path>`. */
export function validateTemplates(
  catalogue: TemplateCatalogue,
  files: Map<string, Uint8Array>,
): PreparedTemplate[] {
  return catalogue.templates.map((entry) => {
    const text = readText(files, entry.file);
    if (text.length > STORY_LIMITS.directionUnits) {
      throw new Error(
        `Template exceeds ${String(STORY_LIMITS.directionUnits)} UTF-16 units: ${entry.file}`,
      );
    }
    const { key, title, summary, storyteller, setup } = entry;
    return {
      key,
      title,
      summary,
      text,
      ...(storyteller !== undefined && { storyteller }),
      ...(setup && {
        setup: {
          documents: setup.documents.map(({ path }) => ({
            path,
            text: readText(files, `${key}/${path}`),
          })),
          atHand: setup.atHand,
        },
      }),
    };
  });
}
