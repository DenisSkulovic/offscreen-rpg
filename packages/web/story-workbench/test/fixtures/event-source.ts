import { vi } from 'vitest';
import { OWNER_TAG, STORY } from './evidence';

/**
 * Stands in for the browser's EventSource, which neither happy-dom nor MSW provides here; a test
 * sends the frames.
 */
export class FakeEventSource extends EventTarget {
  static opened: FakeEventSource[] = [];
  closed = false;
  readyState = 0;
  constructor(readonly url: string) {
    super();
    FakeEventSource.opened.push(this);
  }
  close() {
    this.closed = true;
  }
  emit(frame: object | string, name = 'message') {
    const data = typeof frame === 'string' ? frame : JSON.stringify(frame);
    this.dispatchEvent(new MessageEvent(name, { data }));
  }
  /** The connection dropped; the browser reconnects by itself. */
  fail() {
    this.readyState = 0;
    this.dispatchEvent(new Event('error'));
  }
  /** The server answered with anything but a stream; the browser gives up for good. */
  refuse() {
    this.closed = true;
    this.readyState = 2;
    this.dispatchEvent(new Event('error'));
  }
  static open() {
    return FakeEventSource.opened.filter((s) => !s.closed);
  }
}

/** Replaces the browser's EventSource until the case ends. */
export function installEventSource() {
  FakeEventSource.opened = [];
  vi.stubGlobal('EventSource', FakeEventSource);
}

export const ready = { type: 'ready', owner: OWNER_TAG, storyId: STORY };

export const piece = (
  attemptId: string,
  from: number,
  to: number,
  text: string,
  step = 1,
) => ({ type: 'preview', attemptId, step, from, to, text });

export const stream = () => {
  const source = FakeEventSource.open()[0];
  if (!source) {
    throw new Error('no stream is open');
  }
  return source;
};
