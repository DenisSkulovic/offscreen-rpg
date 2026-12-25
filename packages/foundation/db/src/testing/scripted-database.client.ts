import { Client, Pool } from 'pg';
import type { QueryResult } from 'pg';
import { readQuery, toResult } from './query-result.mapper.js';
import type { Script } from './script.state.js';

/** A pg client that never connects: every query is answered by the script. */
class ScriptedClient extends Client {
  constructor(private readonly script: Script) {
    super();
  }

  override async query(
    config: unknown,
    values?: unknown,
  ): Promise<QueryResult> {
    const { text, values: list, arrayMode } = readQuery(config, values);
    const answer = await this.script.answer({ text, values: list });
    if (answer instanceof Error) {
      throw answer;
    }
    return toResult(text, answer, arrayMode);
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

  override async query(
    config: unknown,
    values?: unknown,
  ): Promise<QueryResult> {
    return await new ScriptedClient(this.script).query(config, values);
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the pool it stands for answers a promise
  override async connect(): Promise<ScriptedClient> {
    return new ScriptedClient(this.script);
  }
}
