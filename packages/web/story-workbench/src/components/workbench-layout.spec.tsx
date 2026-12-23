import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { click } from '../../test/fixtures/render';
import { ALL_OPEN, type OpenPanels } from '../panels';
import { WorkbenchLayout } from './workbench-layout';

const ALL_CLOSED = { documents: false, agent: false };
function show(open?: OpenPanels, narrow = false) {
  const onToggle = vi.fn();
  const refs = { documents: vi.fn(), agent: vi.fn() };
  const centerRef = createRef<HTMLDivElement>();
  const layout = (panels?: OpenPanels) => (
    <WorkbenchLayout
      rootRef={createRef<HTMLDivElement>()}
      centerRef={centerRef}
      center={<button type="button">center</button>}
      panels={panels && { open: panels, narrow, onToggle, refs }}
    />
  );
  const view = render(layout(open));
  return {
    onToggle,
    refs,
    centerRef,
    change: (next?: OpenPanels) => {
      view.rerender(layout(next));
    },
  };
}

const toggles = () =>
  within(screen.getByRole('group', { name: 'Developer panels' }));

describe('WorkbenchLayout', () => {
  it('SWB-4 shows only the center when there is nothing to inspect, and never remounts it', () => {
    const { change, centerRef } = show();
    const center = screen.getByRole('button', { name: 'center' });
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    change(ALL_OPEN);
    expect(screen.getByRole('button', { name: 'center' })).toBe(center);
    change(undefined);
    expect(screen.getByRole('button', { name: 'center' })).toBe(center);
    expect(centerRef.current).toContainElement(center);
  });

  it('SWB-17 offers a toggle for each panel that says whether it is open', async () => {
    const { onToggle } = show({ documents: true, agent: false });
    const documents = toggles().getByRole('button', { name: 'Documents' });
    const agent = toggles().getByRole('button', { name: 'Agent execution' });
    expect(documents).toHaveAttribute('aria-pressed', 'true');
    expect(documents).toHaveAttribute('aria-controls', 'workbench-documents');
    expect(agent).toHaveAttribute('aria-pressed', 'false');
    expect(agent).not.toHaveAttribute('aria-controls');
    await click('Agent execution');
    expect(onToggle).toHaveBeenCalledWith('agent');
  });

  it('SWB-17 hands out an element for each open panel and takes toggles from the keyboard', async () => {
    const { refs, onToggle } = show({ documents: false, agent: true });
    expect(refs.agent).toHaveBeenCalledWith(
      screen.getByRole('complementary', { name: 'Agent execution' }),
    );
    expect(refs.documents).not.toHaveBeenCalled();
    act(() => {
      toggles().getByRole('button', { name: 'Documents' }).focus();
    });
    await userEvent.keyboard('{Enter}');
    expect(onToggle).toHaveBeenCalledWith('documents');
  });

  it('SWB-17 resizes the side panels with the keyboard', async () => {
    // happy-dom does no layout, and the panel group waits for a non-zero width.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1000);
    show(ALL_OPEN);
    expect(
      screen.getByRole('separator', { name: 'Resize agent execution panel' }),
    ).toBeInTheDocument();
    const documents = screen.getByRole('separator', {
      name: 'Resize documents panel',
    });
    expect(documents).toHaveAttribute('aria-valuenow', '25');
    act(() => {
      documents.focus();
    });
    await userEvent.keyboard('{ArrowRight}');
    expect(documents).toHaveAttribute('aria-valuenow', '30');
  });

  it('SWB-18 has no splitter on a narrow screen or with every panel closed', () => {
    const { change } = show(ALL_CLOSED);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    change(ALL_OPEN);
    expect(screen.getAllByRole('separator')).toHaveLength(2);
  });

  it('SWB-18 shows no splitter beside a panel on a narrow screen', () => {
    show({ documents: false, agent: true }, true);
    expect(screen.getAllByRole('complementary')).toHaveLength(1);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });
});
