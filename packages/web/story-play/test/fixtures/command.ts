import { vi } from 'vitest';
import type { Command } from '../../src/use-command';

/** What a part is handed about the participant's command, at rest unless the case says more. */
export const commandState = (over: Partial<Command> = {}): Command => ({
  send: vi.fn(),
  checkStatus: vi.fn(),
  pointer: null,
  unreadable: false,
  sending: false,
  checking: false,
  blocked: false,
  notice: null,
  ...over,
});
