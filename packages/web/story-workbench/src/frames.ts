import {
  type InspectionFrame,
  inspectionFrameSchema,
} from '@offscreen/story-play/schemas';

/** Provisional model text of one attempt. It is never replayed and never a result. */
export interface Preview {
  attemptId: string;
  /** Above 1, the text before it was never received. */
  firstPiece: number;
  lastPiece: number;
  text: string;
  interrupted: boolean;
}

/** Undefined until the first piece; unavailable where nothing can bring one (SWB-10). */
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

/** A gap in the numbered pieces clears the attempt's text (SWB-10); a new attempt starts again. */
export function nextPreview(
  current: Preview | undefined,
  frame: Extract<InspectionFrame, { type: 'preview' }>,
): Preview {
  const { attemptId, from, to, text } = frame;
  if (current?.attemptId !== attemptId) {
    return {
      attemptId,
      firstPiece: from,
      lastPiece: to,
      text,
      interrupted: false,
    };
  }
  if (current.interrupted || from !== current.lastPiece + 1) {
    return { ...current, lastPiece: to, text: '', interrupted: true };
  }
  return { ...current, lastPiece: to, text: current.text + text };
}
