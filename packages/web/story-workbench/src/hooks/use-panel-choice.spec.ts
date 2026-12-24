import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ALL_OPEN } from '../panels';
import { usePanelChoice } from './use-panel-choice';

const ALL_CLOSED = { documents: false, agent: false };
const KEY = 'offscreen.workbench.panels';
const agentOnly = { documents: false, agent: true };
const choice = (standalone: boolean) =>
  renderHook(() => usePanelChoice(standalone)).result;

describe('usePanelChoice', () => {
  it('SWB-4 embedded panels start closed', () => {
    expect(choice(false).current.open).toEqual(ALL_CLOSED);
  });

  it('SWB-22 embedded panels keep only which are open, and follow it next time', () => {
    const result = choice(false);
    act(() => {
      result.current.choose(agentOnly);
    });
    expect(result.current.open).toEqual(agentOnly);
    expect(window.localStorage.getItem(KEY)).toBe(JSON.stringify(agentOnly));
    expect(window.localStorage.length).toBe(1);
    expect(choice(false).current.open).toEqual(agentOnly);
  });

  it('SWB-22 the full screen starts with both open and saves nothing', () => {
    window.localStorage.setItem(KEY, JSON.stringify(ALL_CLOSED));
    const result = choice(true);
    expect(result.current.open).toEqual(ALL_OPEN);
    act(() => {
      result.current.choose(agentOnly);
    });
    expect(result.current.open).toEqual(agentOnly);
    expect(window.localStorage.getItem(KEY)).toBe(JSON.stringify(ALL_CLOSED));
  });

  it('SWB-22 where storage is blocked the choice still works while the screen is shown', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(blocked);
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(blocked);
    const result = choice(false);
    expect(result.current.open).toEqual(ALL_CLOSED);
    act(() => {
      result.current.choose(agentOnly);
    });
    expect(result.current.open).toEqual(agentOnly);
  });
});
