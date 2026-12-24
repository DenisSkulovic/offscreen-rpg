import type { QueryClient } from '@tanstack/react-query';
import { isReadyFor, nextPreview, parseFrame, type Preview } from './frames';
import { devKeys } from './queries';
import { startRead } from './start-read';

export type DevConnection = 'connecting' | 'live' | 'unavailable';

/** A stream that sends no valid frame for this long counts as lost (SWB-8). */
const SILENCE_LIMIT_MS = 30_000;

const FRAMES = [
  'message',
  'ready',
  'changed',
  'heartbeat',
  'preview',
  'preview-unavailable',
] as const;

/** Whose stream it is. */
export interface DevStreamSubject {
  storyId: string;
  ownerTag: string;
}

/** Where a connection puts what it learns. */
export interface DevStreamListener {
  setConnection: (c: DevConnection) => void;
  setPreview: (update: (p: Preview | undefined) => Preview | undefined) => void;
  setPreviewUnavailable: (unavailable: boolean) => void;
}

/**
 * One connection to the stream of one story, open from construction to `close`. Frames are
 * hints, and rows are read again through the audited reads. Nothing is accepted before `ready`
 * names this owner and this story (SWB-7).
 */
export class DevStream {
  private readonly source: EventSource;
  private accepted = false;
  private lost = false;
  private silence: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly client: QueryClient,
    private readonly subject: DevStreamSubject,
    private readonly listener: DevStreamListener,
  ) {
    const { storyId, ownerTag } = subject;
    this.source = new EventSource(
      `/api/dev/stories/${encodeURIComponent(storyId)}/events?owner=${encodeURIComponent(ownerTag)}`,
    );
    for (const name of FRAMES) {
      this.source.addEventListener(name, this.receive);
    }
    this.source.addEventListener('error', this.disconnect);
    this.awaitNextFrame();
  }

  close(): void {
    for (const name of FRAMES) {
      this.source.removeEventListener(name, this.receive);
    }
    this.source.removeEventListener('error', this.disconnect);
    clearTimeout(this.silence);
    this.source.close();
    this.listener.setPreview(() => undefined);
  }

  private readonly receive = (message: Event): void => {
    const frame = parseFrame(Reflect.get(message, 'data'));
    if (isReadyFor(frame, this.subject)) {
      this.accepted = true;
      this.awaitNextFrame();
      this.listener.setPreviewUnavailable(false);
      this.recover();
      return;
    }
    if (!frame || frame.type === 'ready' || !this.accepted) {
      this.source.close();
      this.disconnect();
      return;
    }
    this.awaitNextFrame();
    if (this.lost) {
      this.recover();
    }
    if (frame.type === 'preview') {
      this.listener.setPreview((current) => nextPreview(current, frame));
    } else if (frame.type === 'preview-unavailable') {
      this.listener.setPreviewUnavailable(true);
    } else {
      // A heartbeat reads too: a hint can be lost, and a row can change in place (SWB-9).
      this.reread();
    }
  };

  private readonly disconnect = (): void => {
    this.accepted = false;
    this.lose();
  };

  /** What is on screen may be stale: drop it and read it again, once per loss. */
  private readonly lose = (): void => {
    this.listener.setPreview(() => undefined);
    if (this.lost) {
      return;
    }
    this.lost = true;
    this.listener.setConnection('unavailable');
    startRead(() => this.client.resetQueries({ queryKey: this.queryKey() }))();
  };

  private recover(): void {
    this.lost = false;
    this.listener.setConnection('live');
    this.reread();
  }

  private reread(): void {
    startRead(() =>
      this.client.invalidateQueries(
        { queryKey: this.queryKey() },
        { cancelRefetch: false },
      ),
    )();
  }

  private queryKey() {
    return devKeys.story(this.subject.ownerTag, this.subject.storyId);
  }

  private awaitNextFrame(): void {
    clearTimeout(this.silence);
    this.silence = setTimeout(this.lose, SILENCE_LIMIT_MS);
  }
}
