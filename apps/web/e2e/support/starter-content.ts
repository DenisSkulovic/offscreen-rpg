// The starters the API is given: the shipped ones and one with a prepared setup of the tests' own, so
// that no case depends on the words of a shipped one.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { REPO_ROOT } from './workspace';

export const PREPARED_STARTER = {
  title: 'The tide clock',
  prompt: 'A clockmaker finds that the tide keeps her hours.',
  document: 'The clockmaker is called Ines.',
};

const catalogueSchema = z.looseObject({ templates: z.array(z.unknown()) });

/** Writes the directory and answers it, for `STARTER_CONTENT_DIR`. */
export function writeStarterContent(workDir: string): string {
  const content = join(workDir, 'starter');
  cpSync(join(REPO_ROOT, 'content/starter'), content, { recursive: true });
  const templates = join(content, 'templates');
  const catalogue = join(templates, 'templates.json');
  const listed = catalogueSchema.parse(
    JSON.parse(readFileSync(catalogue, 'utf8')),
  );
  listed.templates.push({
    key: 'tide-clock',
    title: PREPARED_STARTER.title,
    summary: 'A starter with a prepared setup.',
    file: 'tide-clock.md',
    setup: { documents: [{ path: 'ines.md' }], atHand: ['ines.md'] },
  });
  writeFileSync(catalogue, JSON.stringify(listed));
  writeFileSync(join(templates, 'tide-clock.md'), PREPARED_STARTER.prompt);
  mkdirSync(join(templates, 'tide-clock'));
  writeFileSync(
    join(templates, 'tide-clock', 'ines.md'),
    PREPARED_STARTER.document,
  );
  return content;
}
