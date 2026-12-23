// What a replay of a call may return (MEX-17).
import type { Db } from '@offscreen/db';
import { readTexts } from '@offscreen/text-versioning/store';
import type {
  ModelCallInput,
  ModelCallResult,
  Row,
} from '../model-call.types.js';
import type { OpenCallService } from '../open-calls/open-call.service.js';
import type { CallTelemetryClient } from '../telemetry/call-telemetry.client.js';
import type { ModelCallRepository } from './model-call.repository.js';

/** Resolves a call from its record; it sends nothing. */
export class CallReplayService {
  constructor(
    private readonly db: Db,
    private readonly rows: ModelCallRepository,
    private readonly openCalls: Pick<OpenCallService, 'settleOpenCall'>,
    private readonly telemetry: CallTelemetryClient,
  ) {}

  /** A call that may have been sent is never sent again; only a proven release leads to another send. */
  async recover(input: ModelCallInput): Promise<ModelCallResult> {
    const row = await this.rows.find(input);
    if (row === undefined) {
      return { kind: 'held' };
    }
    if (row.state === 'accepted') {
      return this.readAccepted(input, row);
    }
    // A call that may have been sent and has no result is settled first (MEX-17).
    const state =
      row.state === 'authorized'
        ? (await this.openCalls.settleOpenCall(input, row)).state
        : row.state;
    if (state === 'settled') {
      return { kind: 'failed', reason: 'model_failure' };
    }
    if (state === 'released') {
      return { kind: 'released' };
    }
    this.telemetry.noteUnresolved('unresolved-record');
    return { kind: 'held' };
  }

  /** The committed result of the call, only while its text is present and not erased (MEX-17). */
  private async readAccepted(
    input: ModelCallInput,
    row: Row,
  ): Promise<ModelCallResult> {
    const { resultTextId, resultDigest } = row;
    const [found] =
      resultTextId === null
        ? []
        : await readTexts(this.db, input.scope.id, [resultTextId]);
    if (
      resultDigest === null ||
      found?.state !== 'present' ||
      found.text === undefined
    ) {
      this.telemetry.noteUnresolved('result-unavailable');
      return { kind: 'held' };
    }
    return {
      kind: 'accepted',
      callId: row.id,
      digest: resultDigest,
      resultText: found.text,
    };
  }
}
