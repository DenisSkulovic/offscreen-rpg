import { vi } from 'vitest';
import { OWNER_TAG, STORY } from './evidence';

/**
 * Stands in for the browser's EventSource, which neither happy-dom nor MSW provides here; a test
 * sends the frames.
 */
export class FakeEventSource {
  static opened: FakeEventSource[] = [];
  closed = false;
  private readonly listeners = new Map<string, ((e: Event) => void)[]>();
  constructor(readonly url: string) {
    FakeEventSource.opened.push(this);
  }
  addEventListener(name: string, listener: (e: Event) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  removeEventListener(name: string, listener: (e: Event) => void) {
    this.listeners.set(
      name,
      (this.listeners.get(name) ?? []).filter((l) => l !== listener),
    );
  }
  close() {
    this.closed = true;
  }
  emit(frame: object | string, name = 'message') {
    const data = typeof frame === 'string' ? frame : JSON.stringify(frame);
    for (const l of this.listeners.get(name) ?? []) {
      l(Object.assign(new Event(name), { data }));
    }
  }
  fail() {
    for (const l of this.listeners.get('error') ?? []) {
      l(new Event('error'));
    }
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
) => ({ type: 'preview', attemptId, from, to, text });

export const stream = () => {
  const source = FakeEventSource.open()[0];
  if (!source) {
    throw new Error('no stream is open');
  }
  return source;
};
