// Ordinary product logic shared by both implementations: library, workbench, spend authority, publication.
// Plain functions over node:sqlite. No agent or recovery machinery here (that is recovery.mjs).
import { DatabaseSync } from 'node:sqlite';

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS library (shelf TEXT, path TEXT, rev INTEGER, bytes TEXT, PRIMARY KEY (shelf, path, rev));
    CREATE TABLE IF NOT EXISTS heads (shelf TEXT PRIMARY KEY, rev INTEGER);
    CREATE TABLE IF NOT EXISTS workbench (mission TEXT, path TEXT, bytes TEXT, stamp INTEGER, PRIMARY KEY (mission, path));
    CREATE TABLE IF NOT EXISTS missions (id TEXT PRIMARY KEY, story TEXT, base_rev INTEGER, budget INTEGER, status TEXT);
    CREATE TABLE IF NOT EXISTS permits (mission TEXT, seq INTEGER, state TEXT, PRIMARY KEY (mission, seq));
    CREATE TABLE IF NOT EXISTS publications (mission TEXT PRIMARY KEY, story TEXT, base_rev INTEGER, new_rev INTEGER, scene TEXT, paths TEXT);`);
  return db;
}
const tx = (db, fn) => {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
};

// ---- Library: immutable revisions; a shelf head names the exact edition a mission reads.
export const head = (db, shelf) =>
  db.prepare('SELECT rev FROM heads WHERE shelf = ?').get(shelf)?.rev ?? 0;
export function libraryFiles(db, shelf, rev = head(db, shelf)) {
  return db
    .prepare(
      `SELECT l.path, l.bytes, l.rev FROM library l WHERE shelf = ? AND rev = (
    SELECT MAX(rev) FROM library x WHERE x.shelf = l.shelf AND x.path = l.path AND x.rev <= ?) ORDER BY path`,
    )
    .all(shelf, rev);
}
export function seedShelf(db, shelf, files) {
  tx(db, () => {
    for (const [path, bytes] of Object.entries(files))
      db.prepare('INSERT INTO library VALUES (?, ?, 1, ?)').run(
        shelf,
        path,
        bytes,
      );
    db.prepare('INSERT INTO heads VALUES (?, 1)').run(shelf);
  });
}

// ---- Workbench: private to one mission; stamp is a monotonic per-file version for staleness checks.
export const workbenchFiles = (db, mission) =>
  db
    .prepare(
      'SELECT path, bytes, stamp FROM workbench WHERE mission = ? ORDER BY path',
    )
    .all(mission);
export function workbenchWrite(
  db,
  mission,
  path,
  bytes,
  { expectedStamp, createOnly } = {},
) {
  return tx(db, () => {
    const cur = db
      .prepare('SELECT stamp FROM workbench WHERE mission = ? AND path = ?')
      .get(mission, path);
    if (createOnly && cur)
      throw Object.assign(new Error(`exists: ${path}`), { code: 'EEXIST' });
    if (expectedStamp !== undefined && (cur?.stamp ?? 0) !== expectedStamp)
      throw Object.assign(new Error(`stale: ${path}`), { code: 'ESTALE' });
    const stamp = (cur?.stamp ?? 0) + 1;
    db.prepare(
      'INSERT INTO workbench VALUES (?, ?, ?, ?) ON CONFLICT (mission, path) DO UPDATE SET bytes = excluded.bytes, stamp = excluded.stamp',
    ).run(mission, path, bytes, stamp);
    return stamp;
  });
}

// ---- Missions and spend authority: one permit per provider send, never reissued.
export function startMission(db, { id, story, budget }) {
  db.prepare('INSERT OR IGNORE INTO missions VALUES (?, ?, ?, ?, ?)').run(
    id,
    story,
    head(db, story),
    budget,
    'running',
  );
  return db.prepare('SELECT * FROM missions WHERE id = ?').get(id);
}
export const setStatus = (db, id, status) =>
  db.prepare('UPDATE missions SET status = ? WHERE id = ?').run(status, id);
export const permit = (db, mission, seq) =>
  db
    .prepare('SELECT state FROM permits WHERE mission = ? AND seq = ?')
    .get(mission, seq)?.state;
export function reservePermit(db, mission, seq) {
  return tx(db, () => {
    const { budget } = db
      .prepare('SELECT budget FROM missions WHERE id = ?')
      .get(mission);
    const used = db
      .prepare(
        "SELECT COUNT(*) n FROM permits WHERE mission = ? AND state <> 'released'",
      )
      .get(mission).n;
    if (used >= budget)
      throw Object.assign(new Error('budget exhausted'), { code: 'BUDGET' });
    db.prepare(
      "INSERT INTO permits VALUES (?, ?, 'reserved') ON CONFLICT (mission, seq) DO UPDATE SET state = 'reserved' WHERE state = 'released'",
    ).run(mission, seq);
  });
}
export const markPermit = (db, mission, seq, state) =>
  db
    .prepare('UPDATE permits SET state = ? WHERE mission = ? AND seq = ?')
    .run(state, mission, seq);

// ---- Publication: one transaction; base CAS; selected workbench files only; idempotent per mission.
export function publish(db, mission, { scene, changes }, crash = () => {}) {
  const m = db.prepare('SELECT * FROM missions WHERE id = ?').get(mission);
  const selected = [scene, ...changes];
  if (selected.some((p) => !p.startsWith('story/')))
    throw Object.assign(new Error('only story/ paths are publishable'), {
      code: 'SELECTION',
    });
  const result = tx(db, () => {
    const done = db
      .prepare('SELECT * FROM publications WHERE mission = ?')
      .get(mission);
    if (done) return { ...done, replayed: true };
    if (head(db, m.story) !== m.base_rev)
      throw Object.assign(new Error('library head moved'), {
        code: 'BASE_CONFLICT',
      });
    const files = new Map(
      workbenchFiles(db, mission).map((f) => [f.path, f.bytes]),
    );
    const newRev = m.base_rev + 1;
    for (const p of selected) {
      if (!files.has(p))
        throw Object.assign(new Error(`not staged: ${p}`), {
          code: 'SELECTION',
        });
      db.prepare('INSERT INTO library VALUES (?, ?, ?, ?)').run(
        m.story,
        p.slice('story/'.length),
        newRev,
        files.get(p),
      );
    }
    db.prepare('UPDATE heads SET rev = ? WHERE shelf = ?').run(newRev, m.story);
    db.prepare('INSERT INTO publications VALUES (?, ?, ?, ?, ?, ?)').run(
      mission,
      m.story,
      m.base_rev,
      newRev,
      scene,
      JSON.stringify(selected),
    );
    db.prepare("UPDATE missions SET status = 'published' WHERE id = ?").run(
      mission,
    );
    return { mission, new_rev: newRev };
  });
  crash('after-publish-commit');
  return result;
}

// ---- Server-bound scope: which exact shelves and which mission workbench the agent may see.
export function mounts(db, mission) {
  const m = db.prepare('SELECT * FROM missions WHERE id = ?').get(mission);
  const shelf = (name, rev) => ({
    files: () =>
      libraryFiles(db, name, rev).map((f) => ({
        path: f.path,
        bytes: f.bytes,
        stamp: f.rev,
      })),
    write: null,
  });
  return {
    story: shelf(m.story, m.base_rev),
    reference: shelf('ref-lagoon'),
    skills: shelf('skills'),
    workbench: {
      files: () => workbenchFiles(db, mission),
      write: (path, bytes, opts) =>
        workbenchWrite(db, mission, path, bytes, opts),
    },
  };
}

// ---- Orientation pack: small, host-built; never the whole library.
export function orientation(db, mission) {
  const m = db.prepare('SELECT * FROM missions WHERE id = ?').get(mission);
  const story = libraryFiles(db, m.story, m.base_rev);
  const pick = (name) => story.find((f) => f.path === name)?.bytes ?? '';
  return [
    'You are the Storyteller (PARENT_INSTRUCTIONS). Stage drafts under /workbench/story/; finish with JSON {"scene": path, "changes": [paths]}.',
    `STORY_PROMPT.md:\n${pick('STORY_PROMPT.md')}`,
    `STORYTELLER_PROFILE.md:\n${pick('STORYTELLER_PROFILE.md')}`,
    `Story library (read-only at /story): ${story.map((f) => f.path).join(', ')}. Reference shelf at /reference. Skills at /skills.`,
  ].join('\n\n');
}
