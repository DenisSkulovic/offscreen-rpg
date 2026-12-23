import { act } from '@testing-library/react';
import { vi } from 'vitest';

/** Stands in for the browser stream, which happy-dom and MSW cannot serve; silent unless driven. */
export class FakeEventSource extends EventTarget {
  static opened: FakeEventSource[] = [];
  closed = false;
  constructor(readonly url: string) {
    super();
    FakeEventSource.opened.push(this);
  }
  close() {
    this.closed = true;
  }
  open() {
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
  fail() {
    act(() => {
      this.dispatchEvent(new Event('error'));
    });
  }
}

export function stubEventSource() {
  FakeEventSource.opened = [];
  vi.stubGlobal('EventSource', FakeEventSource);
}
