import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { click } from '../../test/fixtures/render';
import { PanelToggles } from './panel-toggles';

describe('PanelToggles', () => {
  it('SWB-4 shows which panel is open and reports a toggle', async () => {
    const onToggle = vi.fn();
    render(
      <PanelToggles
        open={{ documents: true, agent: false }}
        onToggle={onToggle}
      />,
    );
    expect(screen.getByRole('button', { name: 'Documents' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await click('Agent execution');
    expect(onToggle).toHaveBeenCalledWith('agent');
  });
});
