import type { StoryView } from '@offscreen/story-play/schemas';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { commandState } from '../../test/fixtures/command';
import { passage, view } from '../../test/fixtures/story';
import { ChoiceList } from './choice-list';

const current = passage(1, 'x');
const list = () => screen.getByRole('list', { name: 'What you can do' });

describe('ChoiceList', () => {
  it('SPW-2 SPW-5 SPW-37 offers each option once, with its risk, and sends the one chosen with the reported maximum', async () => {
    const command = commandState();
    render(<ChoiceList view={view(current)} command={command} />);
    expect(within(list()).getAllByRole('button')).toHaveLength(2);
    expect(within(list()).getByText('Costly')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Walk away' }));
    expect(command.send).toHaveBeenCalledExactlyOnceWith({
      kind: 'choose',
      passage: 1,
      option: 1,
      maximum: '12000',
    });
  });

  it.each<[string, StoryView, boolean]>([
    ['a command is out or unresolved', view(current), true],
    [
      'a step is under way',
      view(current, {
        continuation: { state: 'writing', activity: 'reading' },
      }),
      false,
    ],
    ['the server offers no next step', view(current, { next: null }), false],
    [
      'the passage already has its choice',
      view({ ...current, chosen: 0 }),
      false,
    ],
  ])('SPW-6 SPW-23 options are inert when %s', (_name, shown, blocked) => {
    render(<ChoiceList view={shown} command={commandState({ blocked })} />);
    expect(
      screen.getByRole('button', { name: 'Open the door' }),
    ).toBeDisabled();
  });

  it('SPW-44 offers nothing before the first passage', () => {
    render(<ChoiceList view={view(null)} command={commandState()} />);
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
