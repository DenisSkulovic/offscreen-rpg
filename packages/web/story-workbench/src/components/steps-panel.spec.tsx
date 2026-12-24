import type { InspectionSteps } from '@offscreen/story-play/schemas';
import { render, screen, within } from '@testing-library/react';
import { type ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  attempt,
  LATEST,
  OLDER,
  step,
  steps,
} from '../../test/fixtures/evidence';
import { click, pickOlder } from '../../test/fixtures/render';
import { chosenAttempt, listAttempts } from '../attempts';
import { StepsPanel } from './steps-panel';

type Panel = ComponentProps<typeof StepsPanel>;
type Props = Omit<Panel, 'attempts' | 'chosen'> & {
  steps: InspectionSteps | undefined;
};

/** The panel as the session hands it the read. */
function Shown({ steps: read, ...rest }: Readonly<Props>) {
  const attempts = read && listAttempts(read);
  const chosen = attempts && chosenAttempt(attempts, rest.picked);
  return <StepsPanel {...rest} attempts={attempts} chosen={chosen} />;
}

const offline: Props['live'] = {
  connection: 'unavailable',
  preview: undefined,
  unavailable: false,
};
const live: Props['live'] = { ...offline, connection: 'live' };

function show(props: Partial<Props> = {}) {
  const all: Props = {
    steps: steps('one'),
    loading: false,
    failed: false,
    onRetry: vi.fn(() => Promise.resolve()),
    picked: undefined,
    onPick: vi.fn(),
    live: offline,
    ...props,
  };
  const view = render(<Shown {...all} />);
  return {
    ...all,
    with: (next: Partial<Props>) => {
      view.rerender(<Shown {...all} {...next} />);
    },
  };
}

const attemptRegion = () => screen.getByRole('region', { name: 'Attempt' });
const configuration = () =>
  screen.getByRole('region', { name: 'Admitted configuration' });

describe('StepsPanel', () => {
  it('SWB-16 announces that it is loading', () => {
    show({ steps: undefined, loading: true });
    expect(screen.getByRole('status')).toHaveTextContent('Loading the steps');
  });

  it('SWB-16 a failed read is an alert with a retry that hides the earlier rows', async () => {
    const { onRetry } = show({ failed: true });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Steps could not be read.',
    );
    expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    await click('Try again');
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('SWB-12 an empty story says the Storyteller has not worked on it', () => {
    show({ steps: [] });
    expect(
      screen.getByText(/has not worked on this story yet/),
    ).toBeInTheDocument();
  });

  it('SWB-6 follows the latest attempt and reports a pick', async () => {
    const { onPick } = show();
    expect(screen.getByText('one-latest')).toBeVisible();
    expect(screen.getByText('Following the latest.')).toBeVisible();
    expect(
      screen.getByRole('combobox', { name: 'Attempt' }),
    ).toHaveAccessibleDescription('Following the latest.');
    await pickOlder();
    expect(onPick).toHaveBeenCalledWith(OLDER);
  });

  it('SWB-6 shows the picked attempt and offers to follow the latest again', async () => {
    const { onPick } = show({ picked: OLDER });
    expect(screen.getByText('one-older')).toBeVisible();
    expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Attempt' })).toHaveTextContent(
      'Attempt 1: failed',
    );
    await click('Follow the latest');
    expect(onPick).toHaveBeenCalledWith(undefined);
  });

  it('SWB-11 SWB-20 shows each attempt with its state in a badge', () => {
    const shown = show();
    expect(within(attemptRegion()).getByText('published')).toBeVisible();
    expect(within(attemptRegion()).getByText('published')).toHaveAttribute(
      'data-slot',
      'badge',
    );
    shown.with({ picked: OLDER });
    expect(within(attemptRegion()).getByText('failed')).toBeVisible();
  });

  it('SWB-11 SWB-12 names each attempt state, tool call and missing result', () => {
    show({ picked: OLDER });
    expect(within(attemptRegion()).getByText('failed')).toBeVisible();
    expect(screen.getByText('write_file: not invoked')).toBeVisible();
    expect(screen.getByText('No result was recorded.')).toBeVisible();
  });

  it('SWB-11 names the failure of a failed attempt', () => {
    show({ picked: OLDER });
    expect(screen.getByText(/Failure: model_failure/)).toBeVisible();
  });

  it('SWB-12 names a call or tool call that was not recorded', () => {
    show({
      steps: steps('one', {
        attempts: [
          attempt(LATEST, 'admitted', 'x', { calls: [], toolCalls: [] }),
        ],
      }),
    });
    expect(screen.getByText('No model call was recorded.')).toBeVisible();
    expect(screen.getByText('No tool call was recorded.')).toBeVisible();
  });

  it('SWB-12 names not applicable and erased text instead of showing them empty', () => {
    const shown = show({
      steps: steps('one', {
        attempts: [
          attempt(LATEST, 'admitted', 'x', {
            calls: [],
            toolCalls: [],
            coverage: {
              calls: 'not applicable',
              toolCalls: 'not applicable',
            },
          }),
          attempt(OLDER, 'published', 'y', {
            calls: [
              {
                input: '',
                inputContent: 'erased',
                output: '',
                outputContent: 'corrupt',
              },
            ],
          }),
        ],
      }),
      picked: LATEST,
    });
    expect(screen.getAllByText('not applicable')).toHaveLength(2);
    shown.with({ picked: OLDER });
    expect(screen.getByText('erased')).toBeVisible();
    expect(screen.getByText('corrupt')).toBeVisible();
  });

  it('SWB-13 shows the exact expense', () => {
    show();
    expect(screen.getByText('Expense: 1500 microusd')).toBeVisible();
  });

  it('SWB-13 labels a scripted run as synthetic', () => {
    show({ steps: steps('one', { mode: 'scripted' }) });
    expect(
      screen.getByText(/Expense: 1500 microusd \(synthetic/),
    ).toBeVisible();
  });

  it('SWB-14 shows evidence text as literal text', () => {
    const hostile = '<img src=x onerror=alert(1)>';
    show({ steps: steps(hostile) });
    expect(screen.getByText(`${hostile}-latest`)).toBeVisible();
    expect(document.querySelector('img')).toBeNull();
  });

  it('SWB-12 shows the admitted configuration as literal text', () => {
    show();
    expect(
      within(configuration()).getByRole('heading', {
        name: 'Admitted configuration',
      }),
    ).toBeVisible();
    expect(
      screen.getByText('Configured, not proof of model input or tool use'),
    ).toBeVisible();
    expect(screen.getByText(/Configuration revision 2/)).toBeVisible();
    // SP-146: no setting beside the profile is captured, so none is shown.
    expect(screen.queryByText(/[{}]/)).not.toBeInTheDocument();
  });

  it('SWB-12 names a profile that was not recorded', () => {
    show({
      steps: [
        step('one', {
          configuration: {
            revision: 1,
            profile: null,
            ownStorytellerPrompt: false,
          },
        }),
      ],
    });
    expect(screen.getByText('Profile: not recorded')).toBeVisible();
  });

  it('SWB-26 SP-146 says nothing of a storyteller prompt the story does not have', () => {
    show();
    expect(screen.getByText(/revision 3$/)).toBeVisible();
    expect(
      screen.queryByText(/own storyteller prompt/),
    ).not.toBeInTheDocument();
  });

  it('SWB-26 SP-146 says beside the profile that the story has its own storyteller prompt', () => {
    show({
      steps: [
        step('one', {
          configuration: {
            ...step('one').configuration,
            ownStorytellerPrompt: true,
          },
        }),
      ],
    });
    expect(
      screen.getByText(/revision 3, with the story’s own storyteller prompt$/),
    ).toBeVisible();
  });

  it('SWB-10 says the preview is unavailable without a live stream or where it carries none', () => {
    const preview = {
      attemptId: LATEST,
      lastPiece: 1,
      text: 'Once upon',
      interrupted: false,
    };
    const shown = show({ live: { ...offline, preview } });
    expect(screen.getByRole('status')).toHaveTextContent(
      'The preview is unavailable.',
    );
    shown.with({ live: { ...live, preview, unavailable: true } });
    expect(screen.getByRole('status')).toHaveTextContent(
      'The preview is unavailable.',
    );
    expect(screen.queryByText('Once upon')).not.toBeInTheDocument();
  });

  it('SWB-10 labels the preview provisional, and shows it only for its attempt', () => {
    const preview = {
      attemptId: LATEST,
      lastPiece: 1,
      text: 'Once upon',
      interrupted: false,
    };
    const shown = show({ live: { ...live, preview } });
    expect(
      screen.getByRole('heading', { name: 'Live preview (provisional)' }),
    ).toBeVisible();
    expect(screen.getByText('Once upon')).toBeVisible();
    shown.with({ picked: OLDER, live: { ...live, preview } });
    expect(screen.queryByText('Once upon')).not.toBeInTheDocument();
    expect(screen.getByText('No preview yet.')).toBeVisible();
  });

  it('SWB-10 shows an interrupted preview as interrupted', () => {
    show({
      live: {
        ...live,
        preview: {
          attemptId: LATEST,
          lastPiece: 7,
          text: '',
          interrupted: true,
        },
      },
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'The preview was interrupted.',
    );
  });
});
