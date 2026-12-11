// D1 worker process: node d1/worker.mjs <address> <taskQueue> <workflowBundlePath>. CRASH_AT kills it for real.
import { join } from 'node:path';
import { NativeConnection, Worker } from '@temporalio/worker';
import { Context } from '@temporalio/activity';
import { runMission } from '../run-mission.mjs';
import { openDb } from '../shared/product.mjs';
import { openJournal, assess } from '../shared/recovery.mjs';

const [address, taskQueue, codePath] = process.argv.slice(2);
const activities = {
  async runMissionActivity(args) {
    const beat = setInterval(() => Context.current().heartbeat(), 300);
    try {
      return await runMission(args);
    } finally {
      clearInterval(beat);
    }
  },
  async inspectMission({ dir, mission }) {
    const db = openDb(join(dir, 'app.db'));
    openJournal(db);
    return assess(db, mission);
  },
};
const worker = await Worker.create({
  connection: await NativeConnection.connect({ address }),
  taskQueue,
  workflowBundle: { codePath },
  activities,
});
console.log('worker-ready');
await worker.run();
