import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLeaveWarning } from '@offscreen/design-system';
import { describe, expect, it } from 'vitest';
import {
  navigate,
  onLeaveQuestion,
  WithRouter,
} from '../../test/fixtures/router';
import { ControlLink } from './control-link';

function PageWithLink({ inDoubt }: { inDoubt: boolean }) {
  useLeaveWarning(inDoubt ? 'Leave the change?' : null);
  return <ControlLink href="/control">Accounts</ControlLink>;
}

describe('ControlLink', () => {
  it.each([
    { inDoubt: false, answer: false, asked: 0, followed: 1 },
    { inDoubt: true, answer: false, asked: 1, followed: 0 },
    { inDoubt: true, answer: true, asked: 1, followed: 1 },
  ])(
    'ADW-23 in doubt $inDoubt, answered $answer: asks $asked times and is followed $followed times',
    async ({ inDoubt, answer, asked, followed }) => {
      const question = onLeaveQuestion(answer);
      render(<PageWithLink inDoubt={inDoubt} />, { wrapper: WithRouter });
      await userEvent.setup().click(screen.getByRole('link'));
      expect(question).toHaveBeenCalledTimes(asked);
      expect(navigate).toHaveBeenCalledTimes(followed);
    },
  );
});
