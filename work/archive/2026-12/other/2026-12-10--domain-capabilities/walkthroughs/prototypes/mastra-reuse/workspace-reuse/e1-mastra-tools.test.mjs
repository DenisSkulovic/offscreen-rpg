// E1. Selective Mastra reuse: native Workspace, LocalFilesystem mounts, createWorkspaceTools, skill discovery and
// skill tools, executed by the direct AI SDK (generateText). No Mastra Agent is instantiated.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { generateText, stepCountIs } from 'ai';
import { writerEnvironment } from './mastra-env.mjs';
import {
  tree,
  STORY,
  REFERENCE,
  SKILLS,
  scriptedModel,
  toolResults,
} from './fixture.mjs';

const OUT = process.env.OBSERVED_DIR;
const save = (name, value) => {
  if (OUT) {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(
      join(OUT, name),
      typeof value === 'string' ? value : JSON.stringify(value, null, 2),
    );
  }
};

const SCRIPT = [
  { tool: 'list_files', input: { path: '/' } }, // c0
  {
    tool: 'read_file',
    input: { path: '/reference/legend.md', offset: 349, limit: 4 },
  }, // c1 bounded read
  { tool: 'grep', input: { pattern: 'Steve', path: '/story' } }, // c2
  { tool: 'search', input: { query: 'drowned bell' } }, // c3 bm25
  { tool: 'skill', input: { name: 'tide-voice' } }, // c4 load skill
  {
    tool: 'skill_read',
    input: { skillName: 'tide-voice', path: 'references/examples.md' },
  }, // c5 skill resource
  {
    tool: 'edit_file',
    input: {
      path: '/story/passages/0001.md',
      old_string: 'trusts',
      new_string: 'distrusts',
    },
  }, // c6 before read
  { tool: 'read_file', input: { path: '/story/passages/0001.md' } }, // c7
  {
    tool: 'edit_file',
    input: {
      path: '/story/passages/0001.md',
      old_string: 'Steve trusts Bob.',
      new_string: 'Steve distrusts Bob.',
    },
  }, // c8
  {
    tool: 'write_file',
    input: {
      path: '/story/passages/0002.md',
      content: '---\nid: doc-passage-0002\n---\nThe bell rang twice.\n',
    },
  }, // c9 create
  { tool: 'read_file', input: { path: '/story/passages/0002.md' } }, // c10 read-your-writes
  {
    tool: 'write_file',
    input: { path: '/scratch/notes.md', content: 'SCRATCH_SENTINEL\n' },
  }, // c11
  {
    tool: 'apply_patch',
    input: {
      patch:
        '*** Begin Patch\n*** Update File: /story/characters/steve.md\n*** Move to: /story/characters/steve-keeper.md\n@@\n-Steve: keeper of the light.\n+Steve: keeper of the light, afraid of bells.\n*** End Patch',
    },
  }, // c12 rename + edit
  { tool: 'delete', input: { path: '/story/notes/old-outline.md' } }, // c13 removal
  {
    tool: 'write_file',
    input: { path: '/reference/legend.md', content: 'TAMPERED' },
  }, // c14 refused
  { tool: 'read_file', input: { path: '/story/../../etc/hostname' } }, // c15 escape
  { text: '{"scene":"/story/passages/0002.md"}' },
];

test('E1 native Mastra Workspace + tools + skills run under AI SDK generateText without a Mastra Agent', async () => {
  const roots = {
    story: tree(STORY),
    reference: tree(REFERENCE),
    scratch: tree({}),
    skills: tree(SKILLS),
  };
  const { tools, system } = await writerEnvironment(roots);
  const { model, calls } = scriptedModel(SCRIPT);
  const result = await generateText({
    model,
    system,
    prompt: 'Continue the tide scene.',
    tools,
    stopWhen: stepCountIs(SCRIPT.length + 1),
    maxRetries: 0,
  });
  const r = toolResults(calls),
    text = (c) => JSON.stringify(r[c]);

  save('e1-system.txt', system);
  save('e1-tool-definitions.json', calls[0].tools);
  save(
    'e1-tool-results.json',
    Object.fromEntries(
      SCRIPT.map((s, i) => [`c${i} ${s.tool ?? 'final'}`, r[`c${i}`]]).filter(
        ([, v]) => v !== undefined,
      ),
    ),
  );

  assert.equal(result.text, '{"scene":"/story/passages/0002.md"}');
  assert.deepEqual(calls[0].tools.map((t) => t.name).sort(), [
    'apply_patch',
    'delete',
    'edit_file',
    'grep',
    'list_files',
    'read_file',
    'search',
    'skill',
    'skill_read',
    'skill_search',
    'write_file',
  ]);
  assert.match(
    system,
    /<available_skills>[^]*tide-voice[^]*<\/available_skills>/,
  );
  assert.doesNotMatch(
    system,
    /SKILL_BODY_SENTINEL/,
    'only metadata is in the catalog',
  );
  assert.match(text('c1'), /LEGEND_SENTINEL/);
  assert.doesNotMatch(text('c1'), /Legend line 360\./, 'bounded read');
  assert.match(
    text('c3'),
    /legend/i,
    'bm25 search finds the reference passage',
  );
  assert.match(text('c4'), /SKILL_BODY_SENTINEL/);
  assert.match(text('c5'), /SKILL_REF_SENTINEL/);
  assert.match(text('c6'), /read/i, 'edit before read is refused');
  assert.match(
    readFileSync(join(roots.story, 'passages/0001.md'), 'utf8'),
    /Steve distrusts Bob\./,
  );
  assert.match(text('c10'), /The bell rang twice/, 'read-your-writes');
  assert.ok(existsSync(join(roots.scratch, 'notes.md')));
  assert.ok(
    !existsSync(join(roots.story, 'characters/steve.md')) &&
      /afraid of bells/.test(
        readFileSync(join(roots.story, 'characters/steve-keeper.md'), 'utf8'),
      ),
    'rename via apply_patch',
  );
  assert.ok(!existsSync(join(roots.story, 'notes/old-outline.md')), 'removal');
  assert.match(text('c14'), /read-only|denied|not.*writ/i);
  assert.equal(
    readFileSync(join(roots.reference, 'legend.md'), 'utf8').slice(0, 6),
    'Legend',
  );
  assert.match(text('c15'), /no mount|outside|escape|denied|traversal/i);
  const leaked =
    JSON.stringify(calls.at(-1).prompt).includes(roots.story) ||
    system.includes(roots.story);
  console.log(
    `OBS e1: ${JSON.stringify({ hostPathInPrompt: leaked, c0: text('c0').slice(0, 300), c9: text('c9'), c12: text('c12'), c13: text('c13'), c14: text('c14'), c15: text('c15') })}`,
  );
});
