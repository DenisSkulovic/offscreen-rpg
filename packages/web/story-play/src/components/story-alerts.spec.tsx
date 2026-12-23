import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { commandState } from '../../test/fixtures/command';
import { passage, view } from '../../test/fixtures/story';
import { StoryAlerts } from './story-alerts';

function show(over: Partial<ComponentProps<typeof StoryAlerts>>) {
  const onRetry = vi.fn();
  const { container } = render(
    <StoryAlerts
      view={view(passage(1, 'x'))}
      command={commandState()}
      failed={false}
      onRetry={onRetry}
      {...over}
    />,
  );
  return { onRetry, container };
}

describe('StoryAlerts', () => {
  it('SPW-34 says nothing when nothing is wrong', () => {
    expect(show({}).container).toBeEmptyDOMElement();
    expect(show({ view: undefined }).container).toBeEmptyDOMElement();
  });

  it.each([
    ['Try again', { view: undefined }, /unavailable right now/],
    ['Refresh', {}, /could not be refreshed/],
  ])('SPW-24 a failed read is said, with %s', async (name, over, words) => {
    const { onRetry } = show({ ...over, failed: true });
    expect(screen.getByText(words)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('SPW-16 SPW-10 shows the notice of the last command and an unreadable record', () => {
    show({
      command: commandState({
        notice: { code: 'allowanceUsedUp' },
        unreadable: true,
      }),
    });
    expect(screen.getByText(/allowance cannot pay/)).toBeInTheDocument();
    expect(screen.getByText(/cannot read its record/)).toBeInTheDocument();
  });
});
