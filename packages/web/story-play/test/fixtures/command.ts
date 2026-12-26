import { vi } from 'vitest';
import type { Command } from '../../src/hooks/use-command';

/** What a part is handed about the participant's command, at rest unless the case says more. */
export const commandState = (over: Partial<Command> = {}): Command => ({
  status: 'idle',
  pressed: null,
  notice: null,
  send: vi.fn(),
  checkStatus: vi.fn(),
  sendAgain: vi.fn(),
  ...over,
});
