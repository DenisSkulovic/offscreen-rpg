import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithQuery } from '../../test/fixtures/render';
import { OWNER, passage, STORY } from '../../test/fixtures/story';
import { PastPassage } from './past-passage';

describe('PastPassage', () => {
  it('SPW-29 SPW-47 shows the passage and its options as text, and offers its illustration', () => {
    renderWithQuery(
      <PastPassage
        storyId={STORY}
        ownerTag={OWNER}
        passage={{
          ...passage(1, 'The tide is out.'),
          illustration: { state: 'none', maximum: '40000' },
        }}
      />,
    );
    const options = screen.getByRole('list', { name: 'Options offered then' });
    expect(within(options).getByText('Walk away (Costly)')).toBeInTheDocument();
    expect(within(options).queryByRole('button')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Illustrate this passage' }),
    ).toBeEnabled();
  });

  it('SPW-39 shows the risk an option was offered with', () => {
    renderWithQuery(
      <PastPassage
        storyId={STORY}
        ownerTag={OWNER}
        passage={passage(1, 'The tide is out.')}
      />,
    );
    const options = screen.getByRole('list', { name: 'Options offered then' });
    expect(within(options).getByText('Walk away (Costly)')).toBeInTheDocument();
  });

  it.todo('SPW-39 a past passage is shown with what it was published with');
});
