import { keepStreamOpen } from '@offscreen/web-http';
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
 * The stream of one story, kept open from construction to `close`. Frames are
 * hints, and rows are read again through the audited reads. Nothing is accepted before `ready`
 * names this owner and this story (SWB-7).
 */
export class DevStream {
  private readonly listening = new AbortController();
  private accepted = false;
  private lost = false;
  private silence: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly client: QueryClient,
    private readonly subject: DevStreamSubject,
    private readonly listener: DevStreamListener,
  ) {
    const { storyId, ownerTag } = subject;
    const { signal } = this.listening;
    keepStreamOpen({
      path: `/api/dev/stories/${encodeURIComponent(storyId)}/events`,
      ownerTag,
      signal,
      listen: (source) => {
        for (const name of FRAMES) {
          source.addEventListener(name, this.receive, { signal });
        }
        source.addEventListener('error', this.disconnect, { signal });
      },
      // A read that is refused closes the panels, and they close this stream (SWB-2, SWB-27).
      readAgain: () => this.reread(),
    });
    this.awaitNextFrame();
  }

  close(): void {
    this.listening.abort();
    clearTimeout(this.silence);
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
      this.listening.abort();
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
      startRead(() => this.reread())();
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
    startRead(() => this.reread())();
  }

  private reread(): Promise<void> {
    return this.client.invalidateQueries(
      { queryKey: this.queryKey() },
      { cancelRefetch: false },
    );
  }

  private queryKey() {
    return devKeys.story(this.subject.ownerTag, this.subject.storyId);
  }

  private awaitNextFrame(): void {
    clearTimeout(this.silence);
    this.silence = setTimeout(this.lose, SILENCE_LIMIT_MS);
  }
}
