import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from './resizable';

// happy-dom does no layout, and the library waits for a non-zero group width
// before it computes panel sizes.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1000);
});

function SidePanelAndStory() {
  return (
    <ResizablePanelGroup orientation="horizontal">
      <ResizablePanel
        id="side"
        collapsible
        collapsedSize="0%"
        minSize="20%"
        defaultSize="30%"
      >
        Side
      </ResizablePanel>
      <ResizableHandle aria-label="Resize side panel" withHandle />
      <ResizablePanel id="story">Story</ResizablePanel>
    </ResizablePanelGroup>
  );
}

describe('Resizable panels', () => {
  it('DS-20 resizes and collapses from the focused separator with the keyboard', async () => {
    const user = userEvent.setup();
    render(<SidePanelAndStory />);
    const separator = screen.getByRole('separator', {
      name: 'Resize side panel',
    });
    expect(separator).toHaveAttribute('aria-valuenow', '30');

    await user.tab();
    expect(separator).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(separator).toHaveAttribute('aria-valuenow', '35');
    await user.keyboard('{Enter}');
    expect(separator).toHaveAttribute('aria-valuenow', '0');
    await user.keyboard('{Enter}');
    expect(separator).toHaveAttribute('aria-valuenow', '35');
  });
});
