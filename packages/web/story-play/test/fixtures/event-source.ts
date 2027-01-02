import { act } from '@testing-library/react';
import { vi } from 'vitest';

/** Stands in for the browser stream, which happy-dom and MSW cannot serve; silent unless driven. */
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
  open() {
    this.readyState = 1;
    act(() => {
      this.dispatchEvent(new Event('open'));
    });
  }
  send(data: unknown) {
    this.sendRaw(JSON.stringify(data));
  }
  sendRaw(data: unknown) {
    act(() => {
      this.dispatchEvent(new MessageEvent('message', { data }));
    });
  }
  /** The sign of life of a quiet stream. */
  alive() {
    act(() => {
      this.dispatchEvent(new MessageEvent('alive', { data: '' }));
    });
  }
  /** The connection dropped; the browser reconnects by itself. */
  fail() {
    this.readyState = 0;
    act(() => {
      this.dispatchEvent(new Event('error'));
    });
  }
  /** The server answered with anything but a stream; the browser gives up for good. */
  refuse() {
    this.closed = true;
    this.readyState = 2;
    act(() => {
      this.dispatchEvent(new Event('error'));
    });
  }
}

/** The streams still open; StrictMode closes the first one of a mount. */
export const openStreams = () =>
  FakeEventSource.opened.filter((source) => !source.closed);

export function openStream(): FakeEventSource {
  const [only] = openStreams();
  if (!only) {
    throw new Error('no open stream');
  }
  return only;
}

export function stubEventSource() {
  FakeEventSource.opened = [];
  vi.stubGlobal('EventSource', FakeEventSource);
}
