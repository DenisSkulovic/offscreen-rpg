import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OWNER_TAG, STORY } from '../../test/fixtures/evidence';
import { renderWithClient } from '../../test/fixtures/render';
import { EmbeddedWorkbench } from './embedded-workbench';

describe('EmbeddedWorkbench', () => {
  it('SWB-4 surrounds the player with panels that start closed', () => {
    renderWithClient(
      <EmbeddedWorkbench storyId={STORY} ownerTag={OWNER_TAG}>
        <p>player</p>
      </EmbeddedWorkbench>,
    );
    expect(screen.getByText('player')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Agent execution' }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });
});
