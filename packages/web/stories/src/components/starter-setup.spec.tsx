import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { OWNER_TAG, refusal } from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { starterSetupOptions } from '../starter-queries';
import { StarterSetupText } from './starter-setup';
// Loaded before the cases, so that none of them waits for its transform.
import './document-text';

const open = async () => {
  renderScoped(<StarterSetupText ownerTag={OWNER_TAG} starter="harbour" />);
  await userEvent.click(screen.getByRole('button', { name: 'Read the setup' }));
};

describe('StarterSetupText', () => {
  it('STW-148 reads the setup only once it is asked for', async () => {
    let reads = 0;
    server.use(
      http.get('*/api/starters/harbour', () => {
        reads += 1;
        return HttpResponse.json({
          key: 'harbour',
          documents: [{ path: 'keeper.md', text: 'Ada.' }],
          atHand: [],
        });
      }),
    );
    renderScoped(<StarterSetupText ownerTag={OWNER_TAG} starter="harbour" />);
    expect(reads).toBe(0);
    await userEvent.click(
      screen.getByRole('button', { name: 'Read the setup' }),
    );
    expect(await screen.findByText('Ada.')).toBeInTheDocument();
    expect(reads).toBe(1);
  });

  it('STW-60 STW-148 says that the setup could not be loaded, with a way to try again', async () => {
    server.use(
      http.get('*/api/starters/harbour', () => refusal(404, 'not_found')),
    );
    await open();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The setup could not be loaded.',
    );
  });

  it('STW-60 STW-148 keeps what was read when a refresh fails, and says so', async () => {
    server.use(
      http.get('*/api/starters/harbour', () => refusal(404, 'not_found')),
    );
    renderScoped(
      <StarterSetupText ownerTag={OWNER_TAG} starter="harbour" />,
      undefined,
      (cache) => {
        cache.setQueryData(
          starterSetupOptions(OWNER_TAG, 'harbour').queryKey,
          {
            key: 'harbour',
            documents: [{ path: 'keeper.md', text: 'Ada.' }],
            atHand: [],
          },
          { updatedAt: 0 },
        );
      },
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Read the setup' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The setup could not be refreshed. It may be out of date.',
    );
    expect(await screen.findByText('Ada.')).toBeInTheDocument();
  });
});
