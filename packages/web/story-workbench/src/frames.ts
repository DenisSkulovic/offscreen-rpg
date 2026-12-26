import {
  type InspectionFrame,
  inspectionFrameSchema,
} from '@offscreen/story-play/schemas';

/** Provisional model text of one attempt. It is never replayed and never a result. */
export interface Preview {
  attemptId: string;
  /** The model step of the newest piece; pieces are numbered within it. */
  step: number;
  /** The text of the steps before it, which a new try of the step starts from again. */
  before: string;
  /** Above 1, the text before it was never received. */
  firstPiece: number;
  lastPiece: number;
  text: string;
  interrupted: boolean;
}

/** Undefined until the first piece; unavailable where nothing can bring one (SWB-38). */
export type LivePreview = Preview | 'unavailable' | undefined;

export function parseFrame(data: unknown): InspectionFrame | undefined {
  if (typeof data !== 'string') {
    return undefined;
  }
  try {
    return inspectionFrameSchema.safeParse(JSON.parse(data)).data;
  } catch {
    return undefined;
  }
}

/** Whether the stream confirms this owner and this story (SWB-7). */
export function isReadyFor(
  frame: InspectionFrame | undefined,
  who: { storyId: string; ownerTag: string },
): boolean {
  return (
    frame?.type === 'ready' &&
    frame.owner === who.ownerTag &&
    frame.storyId === who.storyId
  );
}

/**
 * A gap in the numbered pieces of a model step clears the text until another step, or a new try of
 * one, begins, and a new try replaces the text of the try before it (SWB-37); a new attempt starts
 * again.
 */
export function nextPreview(
  current: Preview | undefined,
  frame: Extract<InspectionFrame, { type: 'preview' }>,
): Preview {
  const { attemptId, step, from, to, text } = frame;
  const alone = {
    attemptId,
    step,
    before: '',
    firstPiece: from,
    lastPiece: to,
    text,
    interrupted: false,
  };
  if (current?.attemptId !== attemptId) {
    return alone;
  }
  return step === current.step && from === 1
    ? startedAgain(current, alone)
    : followedBy(current, alone);
}

/** A new try of the step: the text of the steps before it stays. */
function startedAgain(current: Preview, piece: Preview): Preview {
  const { before } = current;
  const firstPiece = before === '' ? piece.firstPiece : current.firstPiece;
  return { ...piece, before, firstPiece, text: before + piece.text };
}

/** The next pieces of the same step, or the first of another one. */
function followedBy(current: Preview, piece: Preview): Preview {
  const { step, lastPiece } = piece;
  const sameStep = step === current.step;
  if (current.interrupted && !sameStep) {
    return piece;
  }
  const before = sameStep ? current.before : current.text;
  const next = { ...current, step, before, lastPiece };
  const expected = sameStep ? current.lastPiece + 1 : 1;
  if (current.interrupted || piece.firstPiece !== expected) {
    return { ...next, text: '', interrupted: true };
  }
  return { ...next, text: current.text + piece.text };
}
