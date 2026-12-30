import {
  type Passage,
  type StoryView,
  storyViewSchema,
} from '@offscreen/story-play/schemas';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { CommandStatus } from '../command-record';
import { commandState } from '../../test/fixtures/command';
import { passage, view } from '../../test/fixtures/story';
import { ChoiceList } from './choice-list';

type StyledOption = Passage['options'][number];

const current = passage(1, 'x');
const list = () => screen.getByRole('list', { name: 'What you can do' });

describe('ChoiceList', () => {
  it('SPW-2 SPW-5 SPW-37 offers each option once, with its risk, and sends the one chosen', async () => {
    const command = commandState();
    render(<ChoiceList view={view(current)} command={command} />);
    expect(within(list()).getAllByRole('button')).toHaveLength(2);
    expect(within(list()).getByText('Costly')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Walk away' }));
    expect(command.send).toHaveBeenCalledExactlyOnceWith({
      kind: 'choose',
      passage: 1,
      option: 1,
    });
  });

  it.each<[string, StoryView, CommandStatus]>([
    ['another command is out', view(current), 'sending'],
    ['an earlier command is unresolved', view(current), 'unconfirmed'],
    ['its record cannot be read', view(current), 'unreadable'],
    [
      'a step is under way',
      view(current, {
        continuation: { state: 'writing', activity: 'reading' },
      }),
      'idle',
    ],
    [
      'the server offers no next step',
      view(current, { mayChoose: false }),
      'idle',
    ],
    [
      'the passage already has its choice',
      view({ ...current, chosen: 0 }),
      'idle',
    ],
  ])('SPW-6 SPW-37 options are inert when %s', (_name, shown, status) => {
    render(<ChoiceList view={shown} command={commandState({ status })} />);
    expect(
      screen.getByRole('button', { name: 'Open the door' }),
    ).toBeDisabled();
  });

  it('SPW-6 SPW-77 the option that was pressed is busy and keeps the focus; the others are disabled', () => {
    const { rerender } = render(
      <ChoiceList view={view(current)} command={commandState()} />,
    );
    const pressed = screen.getByRole('button', { name: 'Walk away' });
    pressed.focus();
    rerender(
      <ChoiceList
        view={view(current)}
        command={commandState({
          status: 'sending',
          pressed: { kind: 'choose', passage: 1, option: 1 },
        })}
      />,
    );
    expect(pressed).toHaveFocus();
    expect(pressed).toBeEnabled();
    expect(pressed).toHaveAttribute('aria-disabled', 'true');
    expect(
      screen.getByRole('button', { name: 'Open the door' }),
    ).toBeDisabled();
  });

  it('SPW-77 the chosen option keeps the focus while the next passage is written', () => {
    const pressed = {
      kind: 'choose',
      passage: 1,
      option: 1,
    } as const;
    const { rerender } = render(
      <ChoiceList view={view(current)} command={commandState({ pressed })} />,
    );
    const chosen = screen.getByRole('button', { name: 'Walk away' });
    chosen.focus();
    rerender(
      <ChoiceList
        view={view(
          { ...current, chosen: 1 },
          { continuation: { state: 'writing', activity: 'drafting' } },
        )}
        command={commandState({ pressed })}
      />,
    );
    expect(chosen).toHaveFocus();
    expect(chosen).toHaveAttribute('aria-disabled', 'true');
    expect(
      screen.getByRole('button', { name: 'Open the door' }),
    ).toBeDisabled();
  });

  it('SPW-33 every option is reached and chosen by keyboard', async () => {
    const send = vi.fn();
    render(
      <ChoiceList
        view={view(passage(1, 'x'))}
        command={commandState({ send })}
      />,
    );
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Walk away' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ kind: 'choose', passage: 1, option: 1 }),
    );
  });

  it('SPW-77 the options of a newer passage are not shown as the one that was pressed', () => {
    render(
      <ChoiceList
        view={view(passage(2, 'y'))}
        command={commandState({
          status: 'sending',
          pressed: { kind: 'choose', passage: 1, option: 1 },
        })}
      />,
    );
    expect(screen.getByRole('button', { name: 'Walk away' })).toBeDisabled();
  });

  it('SPW-51 an option and its risk read in the direction of their script', () => {
    render(<ChoiceList view={view(current)} command={commandState()} />);
    expect(screen.getByRole('button', { name: 'Walk away' })).toHaveAttribute(
      'dir',
      'auto',
    );
    expect(screen.getByText('Costly')).toHaveAttribute('dir', 'auto');
  });

  it('SPW-60 the chosen option says that the choice was received, also on a page opened later', () => {
    render(
      <ChoiceList
        view={view(
          { ...current, chosen: 1 },
          { continuation: { state: 'writing', activity: 'drafting' } },
        )}
        command={commandState()}
      />,
    );
    const [other, chosen] = within(list()).getAllByRole('listitem');
    expect(chosen).toHaveTextContent('Your choice was received');
    expect(other).not.toHaveTextContent('received');
  });

  it('SPW-86 an option is described by its risk and by the words that it was received', () => {
    render(
      <ChoiceList
        view={view({ ...current, chosen: 0 })}
        command={commandState()}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Open the door' }),
    ).toHaveAccessibleDescription('Your choice was received');
    expect(
      screen.getByRole('button', { name: 'Walk away' }),
    ).toHaveAccessibleDescription('Costly');
  });

  // Not built: a passage without options leaves an empty list and no way on.
  it.fails(
    'SPW-55 offers to read on where the passage offers no options',
    () => {
      render(
        <ChoiceList
          view={view({ ...current, options: [] })}
          command={commandState()}
        />,
      );
      expect(screen.getByRole('button', { name: /read on/i })).toBeEnabled();
    },
  );

  it('SPW-44 offers nothing before the first passage', () => {
    render(<ChoiceList view={view(null)} command={commandState()} />);
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  const styled: StyledOption[] = [
    {
      label: 'Open the door',
      style: { tone: 'red', glow: true, symbol: 'combat' },
    },
    {
      label: 'Walk away',
      risk: 'Costly',
      style: { tone: 'plain', glow: false, symbol: 'talk' },
    },
    { label: 'Wait' },
  ];
  const offering = (options: StyledOption[]) => view({ ...current, options });
  const signOf = (button: HTMLElement) =>
    button.querySelector('[data-slot="sign"]');

  it('SPW-112 an option has the tone, the glow and the sign of its style', () => {
    render(<ChoiceList view={offering(styled)} command={commandState()} />);
    const door = screen.getByRole('button', { name: 'Open the door' });
    const away = screen.getByRole('button', { name: 'Walk away' });
    const wait = screen.getByRole('button', { name: 'Wait' });
    expect(door).toHaveAttribute('data-tone', 'red');
    expect(door).toHaveAttribute('data-glow');
    expect(signOf(door)).toHaveAttribute('aria-hidden', 'true');
    expect(away).not.toHaveAttribute('data-tone');
    expect(away).not.toHaveAttribute('data-glow');
    expect(signOf(away)).toBeInTheDocument();
    expect(signOf(wait)).not.toBeInTheDocument();
  });

  it('SPW-114 an option without a style, or with an unknown one, is plain, and an unknown scene is neutral', () => {
    const style = { tone: 'red', glow: true, symbol: 'combat' };
    const read = storyViewSchema.parse({
      ...view(current),
      passage: {
        ...current,
        options: [
          { label: 'No style' },
          {
            label: 'Plain',
            style: { tone: 'plain', glow: false, symbol: 'none' },
          },
          { label: 'New tone', style: { ...style, tone: 'ultraviolet' } },
          { label: 'New sign', style: { ...style, symbol: 'music' } },
          { label: 'New field', style: { ...style, shape: 'round' } },
        ],
        scene: { base: 'a scene of a newer server' },
      },
    });
    expect(read.passage?.scene).toBeUndefined();
    render(<ChoiceList view={read} command={commandState()} />);
    const buttons = within(list()).getAllByRole('button');
    expect(buttons).toHaveLength(5);
    for (const button of buttons) {
      expect(button).not.toHaveAttribute('data-tone');
      expect(button).not.toHaveAttribute('data-glow');
      expect(signOf(button)).not.toBeInTheDocument();
    }
  });

  it('SPW-115 a style changes no order, words, availability or request', async () => {
    const read = async (options: StyledOption[]) => {
      const command = commandState();
      const { unmount } = render(
        <ChoiceList view={offering(options)} command={command} />,
      );
      const buttons = within(list()).getAllByRole('button');
      const door = screen.getByRole('button', { name: 'Open the door' });
      const away = screen.getByRole('button', { name: 'Walk away' });
      expect(away).toHaveAccessibleDescription('Costly');
      const toned = door.getAttribute('data-tone');
      const seen = {
        words: list().textContent,
        disabled: buttons.map((button) => button.hasAttribute('disabled')),
      };
      await userEvent.click(away);
      const sent = vi.mocked(command.send).mock.calls;
      unmount();
      return { toned, seen, sent };
    };
    const plain = await read(styled.map(({ style: _style, ...rest }) => rest));
    const drawn = await read(styled);
    expect(drawn.toned).toBe('red');
    expect(drawn.seen).toEqual(plain.seen);
    expect(drawn.sent).toEqual(plain.sent);
    expect(drawn.sent).toEqual([[{ kind: 'choose', passage: 1, option: 1 }]]);
  });

  it('SPW-56 says that the story has ended and offers nothing to choose', () => {
    render(
      <ChoiceList
        view={view({ ...current, options: [], ends: true })}
        command={commandState()}
      />,
    );

    expect(screen.getByText('The story has ended.')).toBeVisible();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('SPW-130 a passage without options does not end the story by itself', () => {
    render(
      <ChoiceList
        view={view({ ...current, options: [] })}
        command={commandState()}
      />,
    );

    expect(screen.queryByText(/has ended/)).not.toBeInTheDocument();
  });
});
