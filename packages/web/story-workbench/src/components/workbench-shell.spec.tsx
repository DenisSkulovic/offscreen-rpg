import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { click } from '../../test/fixtures/render';
import { WorkbenchShell } from './workbench-shell';

const defect = new Error('a defect of a panel');
vi.mock('./inspection-session', () => ({
  InspectionSession: () => {
    throw defect;
  },
}));

const show = (storyId: string | undefined) =>
  render(
    <WorkbenchShell storyId={storyId} ownerTag="o" standalone={false}>
      <p>player</p>
    </WorkbenchShell>,
  );

describe('WorkbenchShell', () => {
  it('SWB-4 SWB-23 shows only the children until the story is known', () => {
    show(undefined);
    expect(screen.getByText('player')).toBeVisible();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('SWB-31 a defect in the panels leaves the player in place, says so and is reported once', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    show('story');
    const player = screen.getByText('player');
    await click('Documents');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The developer panels cannot be shown.',
    );
    expect(screen.getByText('player')).toBe(player);
    expect(reportError.mock.calls).toEqual([[defect]]);
  });
});
