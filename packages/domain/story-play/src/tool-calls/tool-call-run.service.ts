import type { ToolInvocation } from '@offscreen/agents/turn';
import type { Db } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { ToolCallRepository } from './tool-call.repository.js';
import type {
  CallAnswer,
  CallDone,
  RecordedCall,
  RunGiven,
  ToolCallScopes,
  TurnRef,
} from './tool-call.types.js';

/** Runs one permitted call once and gives every copy of it one answer. */
export class ToolCallRunService {
  constructor(
    readonly db: Pick<Db, 'transaction'>,
    readonly calls: Pick<ToolCallRepository, keyof ToolCallRepository>,
    readonly texts: Pick<
      TextStoreService,
      'prepareText' | 'putText' | 'readText' | 'isScopeErased'
    >,
    readonly scopes: ToolCallScopes,
  ) {}

  find(_turn: TurnRef, _effectKey: string): Promise<RecordedCall | undefined> {
    return Promise.reject(new Error('not built'));
  }

  answer(
    _turn: TurnRef,
    _call: ToolInvocation,
    _given: RunGiven,
  ): Promise<CallAnswer> {
    return Promise.reject(new Error('not built'));
  }

  record(
    _turn: TurnRef,
    _call: ToolInvocation,
    _done: CallDone,
  ): Promise<CallAnswer> {
    return Promise.reject(new Error('not built'));
  }
}
