// E2 + E3. Filesystem-first writer desk over Git-versioned collections; Mastra's native tools drive the desk.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  existsSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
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
import {
  openLibrary,
  createCollection,
  createStory,
  adopt,
  openMission,
  changes,
  discardChange,
  publish,
  closeMission,
  readAt,
  git,
} from './library.mjs';

const LIB_URL = pathToFileURL(join(import.meta.dirname, 'library.mjs')).href;
const BIG =
  Array.from(
    { length: 50_000 },
    (_, i) => `Chronicle line ${i + 1}: the tide keeps its own ledger.`,
  ).join('\n') + '\n'; // ~2.6 MB
const obs = (k, v) => console.log(`OBS ${k}: ${JSON.stringify(v)}`);

function setup() {
  const lib = openLibrary(mkdtempSync(join(tmpdir(), 'offscreen-lib-')));
  const storyBase = createCollection(lib, 'story-a', tree(STORY));
  const refR1 = createCollection(
    lib,
    'ref-lagoon',
    tree({ ...REFERENCE, 'chronicle.md': BIG }),
  );
  createStory(lib, 'story-a', 'story-a');
  adopt(lib, 'story-a', 'ref-lagoon', refR1);
  return { lib, storyBase, refR1, skills: tree(SKILLS) };
}

test('E2/E3 writer desk: Mastra tools on a Git worktree; selection, discard, frozen adoption, history, atomic publish', async () => {
  const { lib, storyBase, refR1, skills } = setup();
  const desk = openMission(lib, 'story-a', 'm1');
  const { tools, system } = await writerEnvironment({
    story: desk.draft,
    reference: desk.refs['ref-lagoon'],
    scratch: desk.scratch,
    skills,
  });
  const { model, calls } = scriptedModel([
    {
      tool: 'read_file',
      input: { path: '/reference/chronicle.md', offset: 49_998, limit: 3 },
    }, // c0 big doc, bounded
    { tool: 'read_file', input: { path: '/story/passages/0001.md' } }, // c1
    {
      tool: 'edit_file',
      input: {
        path: '/story/passages/0001.md',
        old_string: 'Steve trusts Bob.',
        new_string: 'Steve distrusts Bob.',
      },
    },
    {
      tool: 'write_file',
      input: {
        path: '/story/passages/0002.md',
        content: '---\nid: doc-passage-0002\n---\nThe bell rang twice.\n',
      },
    },
    {
      tool: 'apply_patch',
      input: {
        patch:
          '*** Begin Patch\n*** Update File: /story/characters/steve.md\n*** Move to: /story/characters/steve-keeper.md\n@@\n-Steve: keeper of the light.\n+Steve: keeper of the light, afraid of bells.\n*** End Patch',
      },
    },
    { tool: 'delete', input: { path: '/story/notes/old-outline.md' } },
    { tool: 'read_file', input: { path: '/story/STORY_PROMPT.md' } },
    {
      tool: 'write_file',
      input: { path: '/story/STORY_PROMPT.md', content: 'UNSELECTED_EDIT\n' },
    }, // c7: stays private
    {
      tool: 'write_file',
      input: { path: '/story/draft-idea.md', content: 'UNFINISHED_DRAFT\n' },
    }, // c8: unselected new file
    {
      tool: 'write_file',
      input: { path: '/scratch/notes.md', content: 'SCRATCH_SENTINEL\n' },
    },
    { tool: 'grep', input: { pattern: 'distrusts', path: '/story' } }, // c10 read-your-writes via search
    { text: 'done' },
  ]);
  await generateText({
    model,
    system,
    prompt: 'Continue.',
    tools,
    stopWhen: stepCountIs(13),
    maxRetries: 0,
  });
  const r = toolResults(calls);
  assert.match(JSON.stringify(r.c0), /Chronicle line 49999/);
  assert.match(JSON.stringify(r.c10), /0001\.md/);

  // ---- The desk's change list is just `git status`; scratch is outside the worktree and never appears.
  const listed = changes(desk);
  obs('changes', listed);
  assert.ok(
    !listed.some(
      (c) => c.path.includes('notes.md') && c.path.includes('scratch'),
    ),
  );
  assert.ok(
    listed.some((c) => c.path === 'STORY_PROMPT.md') &&
      listed.some((c) => c.path === 'draft-idea.md'),
  );

  // ---- Durable private draft: a new process re-opening the library sees the same uncommitted desk.
  const reopened = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { openLibrary, openMission, changes } from '${LIB_URL}'; console.log(JSON.stringify(changes(openMission(openLibrary(${JSON.stringify(lib.root)}), 'story-a', 'm1'))));`,
    ],
    { encoding: 'utf8' },
  );
  assert.deepEqual(JSON.parse(reopened.stdout), listed);

  // ---- Frozen adoption: the collection owner edits, then rewrites history and prunes; the pinned edition survives.
  const upstream = tree({ ...REFERENCE, 'legend.md': 'REWRITTEN UPSTREAM\n' });
  git(upstream, 'init', '-q', '-b', 'main');
  git(upstream, 'add', '-A');
  git(upstream, 'commit', '-q', '-m', 'rewrite');
  git(upstream, 'push', '-q', '--force', lib.repo('ref-lagoon'), 'main');
  git(lib.repo('ref-lagoon'), 'reflog', 'expire', '--expire=now', '--all');
  git(lib.repo('ref-lagoon'), 'gc', '-q', '--prune=now');
  assert.match(
    readAt(lib, 'ref-lagoon', refR1, 'legend.md'),
    /LEGEND_SENTINEL/,
  );
  assert.match(
    readFileSync(join(desk.refs['ref-lagoon'], 'legend.md'), 'utf8'),
    /LEGEND_SENTINEL/,
  );

  // ---- Explicit selection; discard one change; publish atomically.
  writeFileSync(
    join(desk.draft, 'passages/0001.md'),
    readFileSync(join(desk.draft, 'passages/0001.md'), 'utf8'),
  ); // no-op touch
  const selected = [
    'passages/0001.md',
    'passages/0002.md',
    'characters/steve.md',
    'characters/steve-keeper.md',
    'notes/old-outline.md',
  ];
  const t0 = performance.now();
  const { edition } = publish(lib, 'm1', {
    scene: 'passages/0002.md',
    selected,
  });
  const publishMs = Math.round(performance.now() - t0);
  assert.equal(
    lib.db.prepare('SELECT edition FROM stories').get().edition,
    edition,
  );
  assert.match(
    readAt(lib, 'story-a', edition, 'passages/0001.md'),
    /distrusts/,
  );
  assert.equal(
    readAt(lib, 'story-a', edition, 'STORY_PROMPT.md'),
    STORY['STORY_PROMPT.md'].trimEnd(),
    'unselected edit not published',
  );
  assert.throws(
    () => readAt(lib, 'story-a', edition, 'draft-idea.md'),
    'unselected new file not published',
  );
  assert.throws(
    () => readAt(lib, 'story-a', edition, 'notes/old-outline.md'),
    'removal published',
  );
  assert.match(
    readAt(lib, 'story-a', storyBase, 'notes/old-outline.md'),
    /Outline v0/,
    'removal is not erasure',
  );
  assert.match(
    readAt(lib, 'story-a', storyBase, 'characters/steve.md'),
    /keeper of the light\./,
    'historical read',
  );
  discardChange(desk, 'STORY_PROMPT.md');
  assert.equal(
    readFileSync(join(desk.draft, 'STORY_PROMPT.md'), 'utf8'),
    STORY['STORY_PROMPT.md'],
  );

  // ---- Identity: Git infers renames by content similarity only (observed below); the front-matter id survives.
  const nameStatus = git(
    lib.repo('story-a'),
    'diff',
    '-M',
    '--name-status',
    storyBase,
    edition,
  );
  assert.match(
    readAt(lib, 'story-a', edition, 'characters/steve-keeper.md'),
    /id: doc-char-steve/,
  );
  obs('publish', {
    publishMs,
    nameStatus,
    chronicleBytes: BIG.length,
    size: git(lib.repo('ref-lagoon'), 'count-objects', '-vH')
      .split('\n')
      .find((l) => l.startsWith('size-pack')),
  });
  closeMission(lib, 'm1');
  assert.ok(!existsSync(join(lib.root, 'missions', 'm1')));
});

test('E3 identity: rename + rewrite (and a new document at the old path) defeats Git rename detection; a stable id must live in the document', () => {
  const { lib, storyBase } = setup();
  const desk = openMission(lib, 'story-a', 'm2');
  mkdirSync(join(desk.draft, 'people'));
  git(desk.draft, 'mv', 'characters/steve.md', 'people/keeper.md');
  writeFileSync(
    join(desk.draft, 'people/keeper.md'),
    '---\nid: doc-char-steve\n---\nA wholly new portrait of the keeper, his fear and his debts.\n',
  );
  writeFileSync(
    join(desk.draft, 'characters/steve.md'),
    '---\nid: doc-char-steve-2\n---\nA different Steve, the ferryman.\n',
  ); // new doc at the old path
  const { edition } = publish(lib, 'm2', {
    scene: 'passages/0001.md',
    selected: ['characters/steve.md', 'people/keeper.md'],
  });
  const nameStatus = git(
    lib.repo('story-a'),
    'diff',
    '-M',
    '--name-status',
    storyBase,
    edition,
  );
  obs('identity', nameStatus);
  assert.doesNotMatch(nameStatus, /^R/m, 'git does not infer this rename');
  assert.match(
    readAt(lib, 'story-a', edition, 'people/keeper.md'),
    /id: doc-char-steve\n/,
  );
  assert.match(
    readAt(lib, 'story-a', edition, 'characters/steve.md'),
    /id: doc-char-steve-2/,
  );
});

test('E3 publication: SIGKILL after the commit is prepared leaves only an unreferenced commit; retry publishes once; stale base conflicts', () => {
  const { lib, storyBase } = setup();
  const d3 = openMission(lib, 'story-a', 'm3'),
    d4 = openMission(lib, 'story-a', 'm4');
  writeFileSync(
    join(d3.draft, 'passages/0001.md'),
    '---\nid: doc-passage-0001\n---\nM3 TEXT\n',
  );
  writeFileSync(
    join(d4.draft, 'passages/0001.md'),
    '---\nid: doc-passage-0001\n---\nM4 TEXT\n',
  );
  const script = (crash) => `import { openLibrary, publish } from '${LIB_URL}';
    const r = publish(openLibrary(${JSON.stringify(lib.root)}), 'm3', { scene: 'passages/0001.md', selected: ['passages/0001.md'] },
      c => { console.log(c); ${crash ? "process.kill(process.pid, 'SIGKILL');" : ''} }); console.log(JSON.stringify(r));`;
  const killed = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', script(true)],
    { encoding: 'utf8' },
  );
  assert.equal(killed.signal, 'SIGKILL');
  const orphan = killed.stdout.trim();
  assert.equal(git(lib.repo('story-a'), 'cat-file', '-t', orphan), 'commit');
  assert.equal(
    lib.db.prepare('SELECT edition FROM stories').get().edition,
    storyBase,
    'authority unchanged',
  );
  const retried = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', script(false)],
    { encoding: 'utf8' },
  );
  const published = JSON.parse(
    retried.stdout.trim().split('\n').at(-1),
  ).edition;
  obs('crash', { orphan, published, sameCommit: orphan === published });
  assert.match(
    readAt(lib, 'story-a', published, 'passages/0001.md'),
    /M3 TEXT/,
  );
  assert.throws(
    () =>
      publish(lib, 'm4', {
        scene: 'passages/0001.md',
        selected: ['passages/0001.md'],
      }),
    { code: 'BASE_CONFLICT' },
  );
  assert.equal(
    lib.db.prepare('SELECT edition FROM stories').get().edition,
    published,
  );
});

test('E3b storage: 300 passages x 20 one-file editions as Git commits vs full directory snapshots', () => {
  const files = Object.fromEntries(
    Array.from({ length: 300 }, (_, i) => [
      `passages/${String(i).padStart(4, '0')}.md`,
      `---\nid: p${i}\n---\n${'Prose. '.repeat(280)}\n`,
    ]),
  );
  const dir = tree(files);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'e0');
  for (let e = 1; e < 20; e++) {
    writeFileSync(
      join(dir, `passages/${String(e).padStart(4, '0')}.md`),
      `edited ${e}\n${'Prose. '.repeat(280)}`,
    );
    git(dir, 'commit', '-qam', `e${e}`);
  }
  git(dir, 'gc', '-q');
  const kb = Number(
    git(dir, 'count-objects', '-v')
      .split('\n')
      .find((l) => l.startsWith('size-pack'))
      .split(' ')[1],
  );
  const working = Object.values(files).reduce((n, b) => n + b.length, 0);
  obs('storage', {
    gitPackKB: kb,
    fullSnapshotsKB: Math.round((working * 20) / 1024),
    oneEditionKB: Math.round(working / 1024),
  });
  assert.ok(kb < (working * 20) / 1024 / 10);
});
