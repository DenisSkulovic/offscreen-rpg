import {
  DirectoryNotFoundError,
  FileExistsError,
  FileNotFoundError,
  FilesystemError,
  IsDirectoryError,
  NotDirectoryError,
  PermissionError,
  StaleFileError,
} from '@mastra/core/workspace';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import { AuthorityDenied } from '@offscreen/stories';
import {
  CodecBusyError,
  CorruptContentError,
} from '@offscreen/text-versioning';
import { ContentErasedError } from '../../content/errors.js';
import { CaptureRefusal } from '../../workspace/capture.js';
import { DiscardRefusal } from '../../workspace/discard.js';
import {
  ContentBusyRefusal,
  ContentCorruptRefusal,
  ContentErasedRefusal,
  InvalidWorkingPathError,
  WorkingQuotaError,
} from '../../workspace/file-errors.js';
import { MoveRefusal } from '../../workspace/move.js';
import { EffectHeldError } from '../../workspace/receipts.js';

/** The model sent a pattern or path this mount refuses. Recoverable, known-no-effect. */
export class GrepRefusal extends FilesystemError {
  constructor(code: 'unsupported-pattern' | 'pattern-too-long', path: string) {
    super(code, code, path);
    this.name = 'GrepRefusal';
  }
}

/** Maps a provider or operation error to the owner's refusal; `settleInvocation` trusts it only after known-no-effect. */
export function refusalOf(error: unknown): LocalToolRefusal | undefined {
  if (error instanceof AuthorityDenied) {
    return new LocalToolRefusal('denied', 'authority-denied');
  }
  // A corrupt chain fails closed: nothing is substituted and the call is not retryable.
  if (
    error instanceof ContentCorruptRefusal ||
    error instanceof CorruptContentError
  ) {
    return new LocalToolRefusal('failed', 'corrupt');
  }
  if (error instanceof PermissionError) {
    return new LocalToolRefusal('failed', 'permission-error');
  }
  const table: [new (...args: never[]) => Error, string][] = [
    [FileNotFoundError, 'file-not-found'],
    [DirectoryNotFoundError, 'directory-not-found'],
    [FileExistsError, 'file-exists'],
    [IsDirectoryError, 'is-directory'],
    [NotDirectoryError, 'not-directory'],
    [StaleFileError, 'stale-file'],
    [InvalidWorkingPathError, 'invalid-path'],
    [WorkingQuotaError, 'quota-exceeded'],
    [ContentErasedRefusal, 'content-erased'],
    [ContentBusyRefusal, 'busy'],
    [CodecBusyError, 'busy'],
    [ContentErasedError, 'content-erased'],
    [EffectHeldError, 'effect-held'],
  ];
  for (const [type, code] of table) {
    if (error instanceof type) {
      return new LocalToolRefusal('recoverable', code);
    }
  }
  if (
    error instanceof MoveRefusal ||
    error instanceof DiscardRefusal ||
    error instanceof GrepRefusal
  ) {
    return new LocalToolRefusal('recoverable', error.code ?? 'refused');
  }
  if (error instanceof CaptureRefusal) {
    return new LocalToolRefusal('recoverable', error.code);
  }
  return undefined;
}
