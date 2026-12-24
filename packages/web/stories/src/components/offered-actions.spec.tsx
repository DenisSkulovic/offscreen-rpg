import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { id, OWNER_TAG, refusal } from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { OfferedActions } from './offered-actions';

const failed = {
  state: 'failed',
  storyId: id(3),
  step: {
    state: 'failed',
    reason: 'deadline',
    retry: { attemptId: id(4), maximum: '1000' },
  },
} as const;

describe('the actions offered for a start', () => {
  it.each([
    ['whose connection is lost', () => HttpResponse.error(), false],
    ['that times out', () => HttpResponse.json({}), true],
    ['answered by a server failure', () => refusal(500, 'internal'), false],
    [
      'whose outcome the server does not know',
      () => refusal(503, 'outcome_unknown'),
      false,
    ],
  ])(
    'STW-24 a retry %s reads as not known, never as nothing started',
    async (_name, respond, timedOut) => {
      let sent = 0;
      server.use(
        http.post('*/api/stories/:storyId/attempts/:attemptId/retry', () => {
          sent += 1;
          return respond();
        }),
      );
      renderScoped(
        <OfferedActions
          state={failed}
          ownerTag={OWNER_TAG}
          clientKey={id(9)}
        />,
      );
      const retry = await screen.findByRole('button', {
        name: 'Retry the opening',
      });
      if (timedOut) {
        // The deadline of the next request, the retry, has already passed.
        vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(
          AbortSignal.abort(new DOMException('late', 'TimeoutError')),
        );
      }
      await userEvent.click(retry);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(
        'It is not yet known whether your retry was received.',
      );
      expect(alert).not.toHaveTextContent(/refused|nothing was started/i);
      expect(sent).toBe(1);
    },
  );
});
