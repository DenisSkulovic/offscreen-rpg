import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WorkbenchShell } from './workbench-shell';

vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  useSearchParams: () => new URLSearchParams(),
}));

describe('WorkbenchShell', () => {
  it('SWB-4 shows only the children until the story is known', () => {
    render(
      <WorkbenchShell storyId={undefined} ownerTag="o" standalone={false}>
        <p>player</p>
      </WorkbenchShell>,
    );
    expect(screen.getByText('player')).toBeVisible();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });
});
