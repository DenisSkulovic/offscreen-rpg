// Execution recovery machinery. Shared by both sides but MEASURED SEPARATELY: this is custom agent
// infrastructure, not product logic. Two journals at the only two boundaries that cost money or change
// state (model sends, write tools), plus a start-of-run assessment. No loop, no context reconstruction:
// the framework re-runs its own loop and the journal answers recorded sends/effects in order.
import { MockLanguageModelV4 } from 'ai/test'; // spec-conformant LanguageModelV4 shell; behaviour is ours
import { permit, reservePermit, markPermit, setStatus } from './product.mjs';

export const WRITE_TOOLS = new Set(['write_file', 'edit_file']);
const hold = (reason) =>
  Object.assign(new Error(`HOLD: ${reason}`), { code: 'HOLD' });

export function openJournal(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS observations (mission TEXT, seq INTEGER, response TEXT, PRIMARY KEY (mission, seq));
           CREATE TABLE IF NOT EXISTS effects (mission TEXT, key TEXT, state TEXT, output TEXT, PRIMARY KEY (mission, key));`);
}

/** Before any run: a consumed send without an observation, or a started write without a result, is ambiguous. */
export function assess(db, mission) {
  const status = db
    .prepare('SELECT status FROM missions WHERE id = ?')
    .get(mission).status;
  if (status === 'published' || status === 'held') return status;
  const send = db
    .prepare(
      `SELECT p.seq FROM permits p LEFT JOIN observations o ON o.mission = p.mission AND o.seq = p.seq
                           WHERE p.mission = ? AND p.state = 'consumed' AND o.seq IS NULL`,
    )
    .get(mission);
  const effect = db
    .prepare("SELECT key FROM effects WHERE mission = ? AND state = 'started'")
    .get(mission);
  if (send || effect) {
    setStatus(db, mission, 'held');
    return 'held';
  }
  return 'resume';
}

/** The single path to the provider: replay a recorded observation, or authorize exactly one send. */
export function missionModel({ db, mission, provider, crash }) {
  let seq = 0;
  const doGenerate = async (options) => {
    const n = ++seq;
    const recorded = db
      .prepare(
        'SELECT response FROM observations WHERE mission = ? AND seq = ?',
      )
      .get(mission, n);
    if (recorded) return JSON.parse(recorded.response);
    const state = permit(db, mission, n);
    if (state === 'consumed' || state === 'settled')
      throw hold(`send ${n} outcome unknown`);
    if (state !== 'reserved') reservePermit(db, mission, n);
    crash('after-reserve', n);
    markPermit(db, mission, n, 'consumed');
    let response;
    try {
      response = await provider.send(options);
    } catch (e) {
      if (e.beforeAccept) markPermit(db, mission, n, 'released'); // provider positively refused before acceptance
      throw e; // anything else stays consumed = ambiguous
    }
    crash('after-provider', n);
    db.exec('BEGIN IMMEDIATE');
    db.prepare('INSERT INTO observations VALUES (?, ?, ?)').run(
      mission,
      n,
      JSON.stringify(response),
    );
    markPermit(db, mission, n, 'settled');
    db.exec('COMMIT');
    crash('after-record', n);
    return response;
  };
  return new MockLanguageModelV4({
    provider: 'offscreen-dispatch',
    modelId: 'scripted',
    doGenerate,
  });
}

/** Write-effect journal keyed by toolCallId: a recorded result is replayed; a started-but-unrecorded write holds. */
export function effectJournal({ db, mission, crash }) {
  return {
    before(toolName, key) {
      if (!WRITE_TOOLS.has(toolName)) return undefined;
      const row = db
        .prepare(
          'SELECT state, output FROM effects WHERE mission = ? AND key = ?',
        )
        .get(mission, key);
      if (row?.state === 'done') return { replay: JSON.parse(row.output) };
      if (row) {
        setStatus(db, mission, 'held');
        throw hold(`write ${key} outcome unknown`);
      }
      db.prepare("INSERT INTO effects VALUES (?, ?, 'started', NULL)").run(
        mission,
        key,
      );
      return undefined;
    },
    after(toolName, key, output) {
      if (!WRITE_TOOLS.has(toolName)) return;
      crash('after-effect', key);
      db.prepare(
        "UPDATE effects SET state = 'done', output = ? WHERE mission = ? AND key = ?",
      ).run(JSON.stringify(output ?? null), mission, key);
    },
  };
}
