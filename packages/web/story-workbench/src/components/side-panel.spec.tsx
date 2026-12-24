import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ResizablePanelGroup } from '@offscreen/design-system';
import { SidePanel } from './side-panel';

describe('SidePanel', () => {
  it('SWB-17 is a named complementary region that hands out its element', () => {
    const elementRef = vi.fn();
    render(
      <ResizablePanelGroup orientation="horizontal">
        <SidePanel name="documents" elementRef={elementRef} />
      </ResizablePanelGroup>,
    );
    const panel = screen.getByRole('complementary', { name: 'Documents' });
    expect(elementRef).toHaveBeenCalledWith(panel);
  });
});
