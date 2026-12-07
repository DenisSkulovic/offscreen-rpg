import { createHash } from 'node:crypto';
import {
  maximumTemplateTextUnits,
  starterTemplatesFormat,
  templateCatalogueSchema,
} from './schema.js';

export interface PreparedTemplate {
  key: string;
  version: number;
  digest: string;
  title: string;
  summary: string;
  text: string;
  suggestedProfileKey: string | null;
}

export function templateDigest(entry: {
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

const loneSurrogate =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function isWellFormed(text: string): boolean {
  return !loneSurrogate.test(text);
}

export function validateTemplates(
  catalogueInput: unknown,
  files: Map<string, Uint8Array>,
): PreparedTemplate[] {
  const catalogue = templateCatalogueSchema.parse(catalogueInput);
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
    if (text.length > maximumTemplateTextUnits) {
      throw new Error(`Template exceeds 24000 UTF-16 units: ${entry.file}`);
    }
    if (!isWellFormed(text)) {
      throw new Error(`Template is not well formed Unicode: ${entry.file}`);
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
