// Host entry shared by both sides: start/resume a mission, refuse to run when held, run one side, publish.
// Usage: node run-mission.mjs <a-native|a-tool|b> <dir> <missionId> [budget]
import { join } from 'node:path';
import './shared/nofetch.mjs';
import {
  openDb,
  startMission,
  setStatus,
  orientation,
  publish,
} from './shared/product.mjs';
import {
  openJournal,
  assess,
  missionModel,
  effectJournal,
} from './shared/recovery.mjs';
import { seed, fakeProvider, crash } from './shared/fixture.mjs';

export async function runMission({ side, dir, mission, budget = 40 }) {
  const db = openDb(join(dir, 'app.db'));
  openJournal(db);
  if (!db.prepare('SELECT 1 FROM heads').get()) seed(db);
  startMission(db, { id: mission, story: 'story-a', budget });
  const state = assess(db, mission);
  if (state !== 'resume') return { status: state };
  const model = missionModel({
    db,
    mission,
    provider: fakeProvider({
      ledgerPath: join(dir, 'provider.db'),
      db,
      mission,
    }),
    crash,
  });
  const journal = effectJournal({ db, mission, crash });
  const app =
    side === 'b'
      ? await import('./b-direct/app.mjs')
      : await import('./a-mastra/app.mjs');
  let text;
  try {
    text = await app.run({
      db,
      mission,
      model,
      journal,
      instructions: orientation(db, mission),
      delegation: side === 'a-tool' ? 'tool' : 'native',
    });
  } catch (e) {
    const code =
      e?.code ??
      e?.cause?.code ??
      (/HOLD/.test(String(e?.message))
        ? 'HOLD'
        : /budget/.test(String(e?.message))
          ? 'BUDGET'
          : 'ERROR');
    const status =
      code === 'HOLD'
        ? 'held'
        : code === 'BUDGET'
          ? 'stopped-budget'
          : 'failed';
    if (
      db.prepare('SELECT status FROM missions WHERE id = ?').get(mission)
        .status !== 'held'
    )
      setStatus(db, mission, status);
    return { status, error: String(e?.message ?? e).slice(0, 300) };
  }
  const proposal = JSON.parse(text);
  const strip = (p) => p.replace(/^\/workbench\//, '');
  try {
    return {
      status: 'published',
      ...publish(
        db,
        mission,
        { scene: strip(proposal.scene), changes: proposal.changes.map(strip) },
        (l) => crash(l, mission),
      ),
    };
  } catch (e) {
    setStatus(db, mission, `publish-refused:${e.code}`);
    return { status: `publish-refused:${e.code}` };
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [side, dir, mission, budget] = process.argv.slice(2);
  console.log(
    JSON.stringify(
      await runMission({
        side,
        dir,
        mission,
        budget: budget ? Number(budget) : undefined,
      }),
    ),
  );
}
