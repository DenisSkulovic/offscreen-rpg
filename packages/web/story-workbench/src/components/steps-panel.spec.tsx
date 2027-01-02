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
import { chosenAttempt, listAttempts, preparedSetup } from '../attempts';
import { StepsPanel } from './steps-panel';

type Panel = ComponentProps<typeof StepsPanel>;
interface Props extends Pick<Panel, 'onPick' | 'preview'> {
  steps: InspectionSteps;
  picked: string | undefined;
}

/** The panel as the session hands it the read. */
function Shown({ steps: read, picked, ...rest }: Props) {
  const attempts = listAttempts(read);
  const chosen = chosenAttempt(attempts, picked);
  return (
    <StepsPanel
      {...rest}
      prepared={preparedSetup(read)}
      attempts={attempts}
      chosen={chosen}
      following={picked === undefined}
    />
  );
}

const once: Panel['preview'] = {
  attemptId: LATEST,
  step: 1,
  before: '',
  firstPiece: 1,
  lastPiece: 1,
  text: 'Once upon',
  interrupted: false,
};

function show(props: Partial<Props> = {}) {
  const all: Props = {
    steps: steps('one'),
    picked: undefined,
    onPick: vi.fn(),
    preview: 'unavailable',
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
  it('SWB-12 an empty story says the Storyteller has not worked on it', () => {
    show({ steps: [] });
    expect(
      screen.getByText(/has not worked on this story yet/),
    ).toBeInTheDocument();
  });

  it('SWB-6 follows the latest attempt', () => {
    show();
    expect(screen.getByText('one-latest')).toBeVisible();
    expect(screen.getByText('Following the latest.')).toBeVisible();
    expect(
      screen.getByRole('combobox', { name: 'Attempt' }),
    ).toHaveAccessibleDescription('Following the latest.');
  });

  it('SWB-6 reports a picked attempt', async () => {
    const { onPick } = show();
    await pickOlder();
    expect(onPick).toHaveBeenCalledWith(OLDER);
  });

  it('SWB-6 SWB-20 shows the picked attempt and offers to follow the latest again', async () => {
    const { onPick } = show({ picked: OLDER });
    expect(screen.getByText('one-older')).toBeVisible();
    expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Attempt' })).toHaveTextContent(
      'Attempt 1: failed',
    );
    expect(
      screen.getByRole('button', { name: 'Follow the latest' }),
    ).toHaveAttribute('data-slot', 'button');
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

  it('SWB-45 lists what each model call was sent with', () => {
    const sentWith = {
      instructions: { fixed: 'fixed-digest', profile: 'profile-revision' },
      model: 'model-name',
      tools: [{ name: 'submit', digest: 'submit-digest' }],
      output: 'output-digest',
      settings: { max_tokens: 900, provider: { only: ['host'] } },
    };
    const call = {
      input: 'x',
      inputContent: 'present' as const,
      output: null,
      outputContent: null,
    };
    show({
      steps: steps('one', {
        attempts: [
          attempt(LATEST, 'published', 'x', {
            calls: [{ ...call, sentWith }],
            toolCalls: [],
          }),
        ],
      }),
    });
    expect(screen.getByText('Sent with:')).toBeVisible();
    const list = screen.getByRole('list', { name: 'Sent with:' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'instructions fixed: fixed-digest',
      'instructions profile: profile-revision',
      'model: model-name',
      'tool submit: submit-digest',
      'output specification: output-digest',
      'max_tokens: 900',
      'provider: {"only":["host"]}',
    ]);
  });

  it('SWB-45 SWB-12 says that a call without a record was not recorded', () => {
    show();
    expect(screen.getByText('Sent with: not recorded.')).toBeVisible();
    expect(
      screen.queryByRole('list', { name: 'Sent with:' }),
    ).not.toBeInTheDocument();
  });

  it('SWB-45 SWB-12 says that a call was offered no tools', () => {
    show({
      steps: steps('one', {
        attempts: [
          attempt(LATEST, 'published', 'x', {
            calls: [
              {
                input: 'x',
                inputContent: 'present',
                output: null,
                outputContent: null,
                sentWith: {
                  instructions: {},
                  model: 'model-name',
                  tools: [],
                  settings: {},
                },
              },
            ],
            toolCalls: [],
          }),
        ],
      }),
    });
    expect(screen.getByText('tools: none offered')).toBeVisible();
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
                sentWith: null,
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

  it('SWB-13 SWB-32 shows the exact expense', () => {
    show();
    expect(screen.getByText('Expense: 1500 microusd')).toBeVisible();
  });

  it('SWB-13 labels a scripted run as synthetic', () => {
    show({ steps: steps('one', { mode: 'scripted' }) });
    expect(
      screen.getByText(/Expense: 1500 microusd \(synthetic/),
    ).toBeVisible();
  });

  it('SWB-32 shows the admitted configuration as literal text', () => {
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

  it('SWB-32 shows what the model was given and what it answered', () => {
    show({
      steps: steps('one', {
        attempts: [
          attempt(LATEST, 'published', 'x', {
            calls: [
              {
                input: 'the question',
                inputContent: 'present',
                output: 'the answer',
                outputContent: 'present',
                sentWith: null,
              },
            ],
          }),
        ],
      }),
    });
    expect(within(attemptRegion()).getByText('the question')).toBeVisible();
    expect(within(attemptRegion()).getByText('the answer')).toBeVisible();
  });

  it.each(['admitted', 'running', 'sealed'])(
    'SWB-35 names the expense of a %s attempt as booked so far, not as its cost',
    (state) => {
      show({
        steps: steps('one', {
          attempts: [attempt(LATEST, state, 'x', { expense: '0' })],
        }),
      });
      expect(attemptRegion()).toHaveTextContent('Booked so far: 0 microusd');
      expect(attemptRegion()).not.toHaveTextContent('Expense:');
    },
  );

  it.each(['published', 'failed', 'fenced'])(
    'SWB-35 names the expense of a %s attempt as its expense',
    (state) => {
      show({
        steps: steps('one', { attempts: [attempt(LATEST, state, 'x')] }),
      });
      expect(attemptRegion()).toHaveTextContent('Expense: 1500 microusd');
      expect(attemptRegion()).not.toHaveTextContent('so far');
    },
  );

  // Not built, these three: the inspection API does not disclose the facts.
  const panel = () => attemptRegion().parentElement;

  it.fails(
    'SWB-29 shows the tokens, the reserved amount and the allowance of the attempt',
    () => {
      show();
      expect(panel()).toHaveTextContent(/input tokens/i);
      expect(panel()).toHaveTextContent(/output tokens/i);
      expect(panel()).toHaveTextContent(/reserved/i);
      expect(panel()).toHaveTextContent(/allowance/i);
    },
  );

  it.fails(
    'SWB-33 shows the skills, references and story context of the attempt',
    () => {
      show();
      expect(panel()).toHaveTextContent(/skills/i);
      expect(panel()).toHaveTextContent(/references/i);
      expect(panel()).toHaveTextContent(/passage before/i);
      expect(panel()).toHaveTextContent(/chosen option/i);
    },
  );

  it.fails(
    'SWB-34 shows the times, receipts, dispatches and publication of the attempt',
    () => {
      show();
      expect(panel()).toHaveTextContent(/created/i);
      expect(panel()).toHaveTextContent(/ended/i);
      expect(panel()).toHaveTextContent(/receipt/i);
      expect(panel()).toHaveTextContent(/dispatch/i);
      expect(panel()).toHaveTextContent(/edition/i);
    },
  );

  it('SWB-38 SWB-37 one status that stays says what the preview lacks, and changes with it', () => {
    const shown = show();
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('The preview is unavailable.');
    shown.with({ preview: undefined });
    expect(status).toHaveTextContent('No preview yet.');
    shown.with({ preview: once });
    expect(status).toBeEmptyDOMElement();
    shown.with({ preview: { ...once, firstPiece: 4, lastPiece: 4 } });
    expect(status).toHaveTextContent(
      'Earlier text of this preview is missing.',
    );
    expect(screen.getByText('Once upon')).toBeVisible();
    shown.with({ preview: { ...once, text: '', interrupted: true } });
    expect(status).toHaveTextContent('The preview was interrupted.');
    expect(status).toBeInTheDocument();
  });

  it('SWB-36 labels the preview provisional', () => {
    show({ preview: once });
    expect(
      screen.getByRole('heading', { name: 'Live preview (provisional)' }),
    ).toBeVisible();
    expect(screen.getByText('Once upon')).toHaveAttribute('dir', 'auto');
  });
});

describe('StepsPanel over a prepared step', () => {
  const prepared = step('set', {
    passage: null,
    attempts: [],
    workspace: [],
    prepared: { published: [{ path: 'keeper.md', version: 1 }] },
  });
  const region = () => screen.getByRole('region', { name: 'Prepared setup' });

  it('SWB-44 says that the step was prepared and lists what it published', () => {
    show({ steps: [prepared] });
    expect(region()).toHaveTextContent('no model wrote it');
    expect(within(region()).getByRole('listitem')).toHaveTextContent(
      'keeper.md (version 1)',
    );
    expect(screen.queryByText(/has not worked/)).not.toBeInTheDocument();
  });

  it('SWB-44 keeps saying so beside the attempts of the steps after it', () => {
    show({ steps: [prepared, step('later')] });
    expect(region()).toHaveTextContent('keeper.md');
    expect(attemptRegion()).toBeVisible();
  });
});
