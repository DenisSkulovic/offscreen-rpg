import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { commandState } from '../../test/fixtures/command';
import { renderWithQuery } from '../../test/fixtures/render';
import { passage, view } from '../../test/fixtures/story';
import { CurrentStory } from './current-story';

describe('CurrentStory', () => {
  it('SPW-27 offers a newer passage and dismisses the offer when taken', async () => {
    const dismiss = vi.fn();
    renderWithQuery(
      <CurrentStory
        ownerTag="tag"
        view={view(passage(1, 'The tide is out.'))}
        command={commandState()}
        headingRef={{ current: null }}
        connection="live"
        reading={{ offered: true, settled: true, dismiss }}
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Read new passage' }),
    );
    expect(dismiss).toHaveBeenCalledOnce();
  });
});
