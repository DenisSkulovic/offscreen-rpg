// Specification: the prompt is derived from the published passage's text when the job is
// prepared, and never from erased, missing or blank text (SP-216, SP-214).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { prepareJob } from '../../../src/illustrations/prompt.js';
import {
  depsOf,
  generatorWith,
  illustrationOf,
  passageOf,
  serverOf,
  usageTables,
} from './illustration-fixtures.js';

function promptOf(body: string): string {
  const parsed: unknown = JSON.parse(body);
  return parsed !== null && typeof parsed === 'object' && 'prompt' in parsed
    ? String(parsed.prompt)
    : '';
}

async function prompt(
  text: string,
  options: { erased?: boolean; noPassage?: boolean } = {},
) {
  const generator = generatorWith();
  const { tables, extra } = await passageOf(text, options);
  const { db, statements } = serverOf(
    {
      ...usageTables(),
      ...tables,
      ...(options.noPassage && { story_passage: [] }),
    },
    extra,
  );
  const job = await prepareJob(
    depsOf(db, generator),
    illustrationOf(),
    generator,
  );
  return {
    job,
    statements,
    text: job === undefined ? undefined : promptOf(job.body),
  };
}

it('SP-216: the prompt is the published passage text behind a fixed prefix, quoted at the generator price', async () => {
  const { job, text } = await prompt('The fox crossed the river.');
  assert.equal(
    text,
    'Illustration of this story passage: The fox crossed the river.',
  );
  assert.ok(job !== undefined);
  assert.equal(job.quoteMicrousd, 40_000n);
  assert.deepEqual([job.width, job.height], [1024, 768]);
});

it('SP-216: control characters other than a line feed are replaced by spaces', async () => {
  const { text } = await prompt('one\u0007two\nthree\u007Ffour');
  assert.equal(text, 'Illustration of this story passage: one two\nthree four');
});

it('SP-216: a long passage is cut to the prompt bound at a character boundary', async () => {
  const { text } = await prompt('é'.repeat(3000));
  assert.ok(text !== undefined);
  assert.ok(Buffer.byteLength(text, 'utf8') <= 2000);
  assert.ok(!text.includes('\uFFFD'));
  assert.ok(text.startsWith('Illustration of this story passage: éé'));
});

it('SP-216: a passage whose text is erased, blank or missing gives no prompt', async () => {
  assert.equal((await prompt('gone', { erased: true })).job, undefined);
  assert.equal((await prompt('   \n ')).job, undefined);
  assert.equal((await prompt('text', { noPassage: true })).job, undefined);
});

it('SP-216: a prompt the generator refuses gives no job', async () => {
  const generator = generatorWith();
  const refusing = {
    ...generator,
    prepare: () => {
      throw new Error('refused');
    },
  };
  const { tables, extra } = await passageOf('a passage');
  const { db } = serverOf({ ...usageTables(), ...tables }, extra);
  assert.equal(
    await prepareJob(depsOf(db, refusing), illustrationOf(), refusing),
    undefined,
  );
});
