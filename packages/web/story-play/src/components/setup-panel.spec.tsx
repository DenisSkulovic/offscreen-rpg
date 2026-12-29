import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { commandState } from '../../test/fixtures/command';
import { promptState } from '../../test/fixtures/prompt';
import { OWNER, uuid, view } from '../../test/fixtures/story';
import { SetupPanel } from './setup-panel';

const areaRef = { current: null };

const show = (commands: Parameters<typeof panel>[0]) => render(panel(commands));
const panel = (
  commands: {
    requestSetup?: { stepId: string; revision: number; maximum: string };
  },
  decisionOpen = false,
) => {
  const setup = { current: null, decisionOpen, commands };
  return (
    <SetupPanel
      ownerTag={OWNER}
      view={view(null, {
        setup,
        continuation: { state: 'failed', reason: 'deadline' },
      })}
      setup={setup}
      command={commandState()}
      prompt={promptState()}
      areaRef={areaRef}
    />
  );
};

describe('SetupPanel', () => {
  it('SPW-97 offers no command that the view does not offer, and no reason for one', () => {
    show({});
    expect(screen.getByRole('region', { name: 'Setup' })).toHaveTextContent(
      'The setup could not be written.',
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(/Story Prompt/)).not.toBeInTheDocument();
  });

  it('SPW-91 a first setup that failed takes the place of none', () => {
    show({
      requestSetup: { stepId: uuid(2), revision: 1, maximum: '7000' },
    });
    expect(
      screen.getByRole('button', { name: 'Write a new setup' }),
    ).toHaveAccessibleDescription('It uses your allowance.');
  });
});
