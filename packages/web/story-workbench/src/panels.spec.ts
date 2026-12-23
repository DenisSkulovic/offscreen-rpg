import { describe, expect, it } from 'vitest';
import {
  ALL_OPEN,
  panelsAfterToggle,
  panelsShown,
  parsePanels,
} from './panels';

const ALL_CLOSED = { documents: false, agent: false };
const documentsOnly = { documents: true, agent: false };

describe('parsePanels', () => {
  it('SWB-22 restores which panels were open', () => {
    expect(parsePanels(JSON.stringify(documentsOnly))).toEqual(documentsOnly);
    expect(parsePanels(JSON.stringify(ALL_OPEN))).toEqual(ALL_OPEN);
  });

  it('SWB-4 leaves the panels closed for nothing saved or anything that is not a saved choice', () => {
    for (const saved of [null, 'not json', '"agent"', '{"agent":"yes"}']) {
      expect(parsePanels(saved)).toEqual(ALL_CLOSED);
    }
  });
});

describe('panelsShown', () => {
  it('SWB-18 shows one side panel at a time on a narrow screen', () => {
    expect(panelsShown(ALL_OPEN, true)).toEqual({
      documents: false,
      agent: true,
    });
    expect(panelsShown(documentsOnly, true)).toEqual(documentsOnly);
    expect(panelsShown(ALL_OPEN, false)).toEqual(ALL_OPEN);
  });
});

describe('panelsAfterToggle', () => {
  it('SWB-17 opens and closes one panel and leaves the other on a wide screen', () => {
    expect(panelsAfterToggle(documentsOnly, 'agent', false)).toEqual(ALL_OPEN);
    expect(panelsAfterToggle(ALL_OPEN, 'agent', false)).toEqual(documentsOnly);
  });

  it('SWB-18 replaces the shown panel on a narrow screen', () => {
    expect(panelsAfterToggle(documentsOnly, 'agent', true)).toEqual({
      documents: false,
      agent: true,
    });
    // Both were chosen wide; only the agent panel shows, so its button closes it.
    expect(panelsAfterToggle(ALL_OPEN, 'agent', true)).toEqual(ALL_CLOSED);
    expect(panelsAfterToggle(ALL_OPEN, 'documents', true)).toEqual(
      documentsOnly,
    );
  });
});
