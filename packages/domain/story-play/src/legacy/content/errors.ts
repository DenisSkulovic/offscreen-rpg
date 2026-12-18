import {
  CodecBusyError,
  CorruptContentError,
} from '@offscreen/text-versioning';

/** A content row was erased: recoverable `content-erased`, with the digest and no bytes. */
export class ContentErasedError extends Error {
  constructor(readonly digest: string) {
    super(`content ${digest} is erased`);
    this.name = 'ContentErasedError';
  }
}

/** The recoverable result class of a content failure, or undefined for any other error. */
export function contentFailureClass(
  error: unknown,
): 'content-erased' | 'corrupt' | 'busy' | undefined {
  if (error instanceof ContentErasedError) {
    return 'content-erased';
  }
  if (error instanceof CorruptContentError) {
    return 'corrupt';
  }
  if (error instanceof CodecBusyError) {
    return 'busy';
  }
  return undefined;
}
