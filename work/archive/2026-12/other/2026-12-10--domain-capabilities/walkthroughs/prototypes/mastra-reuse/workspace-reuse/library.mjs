// E2/E3 application code (measured): Library collections as Git repositories, mission drafts as Git worktrees,
// authoritative story pointers in one SQL row. Ordinary Node + git CLI + node:sqlite; no custom document store.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ENV = {
  GIT_AUTHOR_NAME: 'offscreen',
  GIT_AUTHOR_EMAIL: 'library@offscreen.invalid',
  GIT_COMMITTER_NAME: 'offscreen',
  GIT_COMMITTER_EMAIL: 'library@offscreen.invalid',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
};
export const git = (cwd, ...args) =>
  execFileSync('git', args, {
    cwd,
    env: { ...process.env, ...ENV },
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  }).trimEnd();
const err = (code, message) => Object.assign(new Error(message), { code });

export function openLibrary(root) {
  mkdirSync(root, { recursive: true });
  const db = new DatabaseSync(join(root, 'library.db'));
  db.exec(`CREATE TABLE IF NOT EXISTS stories (id TEXT PRIMARY KEY, collection TEXT, edition TEXT, scene TEXT);
           CREATE TABLE IF NOT EXISTS adoptions (story TEXT, collection TEXT, edition TEXT, PRIMARY KEY (story, collection));
           CREATE TABLE IF NOT EXISTS missions (id TEXT PRIMARY KEY, story TEXT, base TEXT, status TEXT);`);
  return { root, db, repo: (id) => join(root, 'collections', `${id}.git`) };
}

/** A collection is a bare repository; an edition is a commit id (immutable, content-addressed). */
export function createCollection(lib, id, seedDir) {
  const repo = lib.repo(id);
  git(lib.root, 'init', '-q', '--bare', '-b', 'main', repo);
  git(seedDir, 'init', '-q', '-b', 'main');
  git(seedDir, 'add', '-A');
  git(seedDir, 'commit', '-q', '-m', `seed ${id}`);
  git(seedDir, 'push', '-q', repo, 'main');
  return git(repo, 'rev-parse', 'main');
}
export const readAt = (lib, collection, edition, path) =>
  git(lib.repo(collection), 'show', `${edition}:${path}`);

/** Frozen adoption: the story records the exact edition and a ref keeps that commit reachable forever. */
export function adopt(lib, story, collection, edition) {
  git(lib.repo(collection), 'update-ref', `refs/adoptions/${story}`, edition);
  lib.db
    .prepare('INSERT OR REPLACE INTO adoptions VALUES (?, ?, ?)')
    .run(story, collection, edition);
}
export function createStory(lib, story, collection) {
  lib.db
    .prepare('INSERT INTO stories VALUES (?, ?, ?, NULL)')
    .run(story, collection, git(lib.repo(collection), 'rev-parse', 'main'));
}

/** Mission desk: a private worktree of the story at its current edition, a scratch dir outside it, pinned references. */
export function openMission(lib, story, mission) {
  const s = lib.db.prepare('SELECT * FROM stories WHERE id = ?').get(story);
  const desk = join(lib.root, 'missions', mission);
  if (!existsSync(join(desk, 'draft'))) {
    git(
      lib.repo(s.collection),
      'worktree',
      'add',
      '-q',
      '-b',
      `mission/${mission}`,
      join(desk, 'draft'),
      s.edition,
    );
    mkdirSync(join(desk, 'scratch'), { recursive: true });
    lib.db
      .prepare("INSERT INTO missions VALUES (?, ?, ?, 'open')")
      .run(mission, story, s.edition);
  }
  const refs = {};
  for (const a of lib.db
    .prepare('SELECT * FROM adoptions WHERE story = ?')
    .all(story)) {
    refs[a.collection] = join(desk, 'refs', a.collection);
    if (!existsSync(refs[a.collection]))
      git(
        lib.repo(a.collection),
        'worktree',
        'add',
        '-q',
        '--detach',
        refs[a.collection],
        a.edition,
      );
  }
  return { draft: join(desk, 'draft'), scratch: join(desk, 'scratch'), refs };
}
export const changes = (desk) =>
  git(desk.draft, 'status', '--porcelain=v1', '-z', '--untracked-files=all')
    .split('\0')
    .filter(Boolean)
    .map((l) => ({ status: l.slice(0, 2).trim(), path: l.slice(3) }));
export const discardChange = (desk, path) => {
  git(desk.draft, 'checkout', 'HEAD', '--', path);
};

/** Publication: prepare an immutable commit of ONLY the selected paths, then one SQL transaction advances the
 *  story's edition and scene with a compare-and-swap on the base. A crash in between leaves an unreferenced commit. */
export function publish(
  lib,
  mission,
  { scene, selected },
  crashAfterCommit = () => {},
) {
  const m = lib.db.prepare('SELECT * FROM missions WHERE id = ?').get(mission);
  if (m.status === 'published') return { replayed: true };
  const s = lib.db.prepare('SELECT * FROM stories WHERE id = ?').get(m.story);
  const draft = join(lib.root, 'missions', mission, 'draft');
  const index = join(lib.root, 'missions', mission, 'publish.index'); // private index: selection only
  const env = { ...process.env, ...ENV, GIT_INDEX_FILE: index };
  const run = (...a) =>
    execFileSync('git', a, { cwd: draft, env, encoding: 'utf8' }).trimEnd();
  rmSync(index, { force: true });
  run('read-tree', m.base);
  run('add', '-A', '--', ...selected); // adds, edits, removals, rename halves
  const commit = run(
    'commit-tree',
    run('write-tree'),
    '-p',
    m.base,
    '-m',
    `publish ${mission}`,
  );
  crashAfterCommit(commit);
  lib.db.exec('BEGIN IMMEDIATE');
  try {
    const moved = lib.db
      .prepare(
        'UPDATE stories SET edition = ?, scene = ? WHERE id = ? AND edition = ?',
      )
      .run(commit, scene, m.story, m.base).changes;
    if (!moved) throw err('BASE_CONFLICT', 'story edition moved');
    lib.db
      .prepare("UPDATE missions SET status = 'published' WHERE id = ?")
      .run(mission);
    lib.db.exec('COMMIT');
  } catch (e) {
    lib.db.exec('ROLLBACK');
    throw e;
  }
  git(lib.repo(s.collection), 'update-ref', 'refs/heads/main', commit, m.base); // convenience mirror, not authority
  return { edition: commit };
}
export function closeMission(lib, mission) {
  // discard the whole desk
  const m = lib.db.prepare('SELECT * FROM missions WHERE id = ?').get(mission),
    s = lib.db.prepare('SELECT * FROM stories WHERE id = ?').get(m.story);
  for (const a of lib.db
    .prepare('SELECT collection FROM adoptions WHERE story = ?')
    .all(m.story))
    git(
      lib.repo(a.collection),
      'worktree',
      'remove',
      '--force',
      join(lib.root, 'missions', mission, 'refs', a.collection),
    );
  git(
    lib.repo(s.collection),
    'worktree',
    'remove',
    '--force',
    join(lib.root, 'missions', mission, 'draft'),
  );
  rmSync(join(lib.root, 'missions', mission), { recursive: true, force: true });
}
