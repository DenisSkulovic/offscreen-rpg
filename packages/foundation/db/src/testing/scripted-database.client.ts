import { Client, Pool, type QueryResult } from 'pg';
import { readQuery, toResult } from './query-result.mapper';
import type { Script } from './script.state';

async function scriptedQuery(
  script: Script,
  config: unknown,
  values: unknown,
): Promise<QueryResult> {
  const { text, values: list, arrayMode } = readQuery(config, values);
  const answer = await script.answer({ text, values: list });
  if (answer instanceof Error) {
    throw answer;
  }
  return toResult(text, answer, arrayMode);
}

/** A pg client that never connects: every query is answered by the script. */
class ScriptedClient extends Client {
  constructor(private readonly script: Script) {
    super();
  }

  override query(config: unknown, values?: unknown): Promise<QueryResult> {
    return scriptedQuery(this.script, config, values);
  }

  release(): void {
    // Nothing to return: the connection never existed.
  }
}

/** A pg Pool whose connections are scripted. `new Pool()` is lazy, so no handle is opened. */
export class ScriptedPool extends Pool {
  constructor(private readonly script: Script) {
    super();
  }

  override query(config: unknown, values?: unknown): Promise<QueryResult> {
    return scriptedQuery(this.script, config, values);
  }

  override connect(): Promise<ScriptedClient> {
    return Promise.resolve(new ScriptedClient(this.script));
  }
}
