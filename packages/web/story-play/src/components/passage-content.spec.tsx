import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '../../test/fixtures/render';
import { OWNER, passage, STORY } from '../../test/fixtures/story';
import { PassageContent } from './passage-content';

function show(over: Partial<ComponentProps<typeof PassageContent>>) {
  const onRetry = vi.fn();
  renderWithQuery(
    <PassageContent
      storyId={STORY}
      ownerTag={OWNER}
      refused={false}
      data={undefined}
      isError={false}
      onRetry={onRetry}
      {...over}
    />,
  );
  return onRetry;
}

const read = { kind: 'passage', passage: passage(1, 'Old words.') } as const;

describe('PassageContent', () => {
  it('SPW-29 announces that the passage is loading', () => {
    show({});
    expect(
      screen.getByRole('status', { name: 'Loading the passage' }),
    ).toBeInTheDocument();
  });

  it('SPW-24 a refusal wins over a passage already read', () => {
    show({ refused: true, data: read });
    expect(
      screen.getByText('This passage is not available.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Old words.')).not.toBeInTheDocument();
  });

  it('SPW-29 keeps a passage already read through a failed reread', () => {
    show({ data: read, isError: true });
    expect(screen.getByText('Old words.')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument();
  });

  it('SPW-24 an outage reads as unavailable with a retry', async () => {
    const onRetry = show({ isError: true });
    expect(
      screen.getByText('The passage is unavailable right now.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
