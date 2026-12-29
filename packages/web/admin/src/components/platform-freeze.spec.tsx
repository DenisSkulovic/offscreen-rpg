import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  changeFreeze,
  findDialog,
  findFreezeButton,
} from '../../test/fixtures/actions';
import {
  onWrite,
  problem,
  saved,
  PLATFORM_FREEZE_WRITES,
} from '../../test/fixtures/answers';
import { renderWithClient } from '../../test/fixtures/render';
import { OBSERVED, OWNER_TAG, change } from '../../test/fixtures/usage';
import { server } from '../../test/server';
import { PlatformFreeze } from './platform-freeze';

function show(answer: () => Response) {
  server.use(http.get('*/api/admin/freeze', answer));
  renderWithClient(<PlatformFreeze ownerTag={OWNER_TAG} />);
  return userEvent.setup();
}

describe('PlatformFreeze', () => {
  it('ADW-65 the platform’s unfreeze dialog says that frozen accounts stay frozen', async () => {
    const user = show(() =>
      HttpResponse.json({ freeze: change(true, '1'), observedAt: OBSERVED }),
    );
    await user.click(await findFreezeButton('Unfreeze'));
    expect(await findDialog('Unfreeze')).toHaveTextContent(
      /except for accounts that are frozen themselves/,
    );
  });

  it('ADW-9 ADW-17 shows a failed read as such, with a retry and no change on offer', async () => {
    show(() => problem(503, 'unavailable'));
    expect(
      await screen.findByText('The platform’s freeze could not be loaded.'),
    ).toBeInTheDocument();
    const alert = within(screen.getByRole('alert'));
    expect(
      alert.getByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /spending$/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/is not frozen/)).not.toBeInTheDocument();
  });

  it('ADW-9 ADW-17 keeps the state last read when it cannot be read again after a change, and offers none until it is', async () => {
    let reads = 0;
    const user = show(() => {
      reads += 1;
      return reads === 1
        ? HttpResponse.json({ freeze: change(true, '1'), observedAt: OBSERVED })
        : problem(503, 'unavailable');
    });
    onWrite(PLATFORM_FREEZE_WRITES, saved);
    await changeFreeze(user, 'Unfreeze', 'Fixed');
    expect(
      await screen.findByText('The platform’s freeze could not be refreshed.'),
    ).toBeInTheDocument();
    expect(screen.getByText('The whole platform is frozen.')).toBeVisible();
    expect(await findFreezeButton('Unfreeze')).toBeDisabled();
  });

  it('ADW-86 says what became of a change before the state is read again', async () => {
    let reads = 0;
    server.use(
      http.get('*/api/admin/freeze', () => {
        reads += 1;
        return reads === 1
          ? HttpResponse.json({ freeze: null, observedAt: OBSERVED })
          : new Promise<Response>(() => undefined);
      }),
    );
    renderWithClient(<PlatformFreeze ownerTag={OWNER_TAG} />);
    const user = userEvent.setup();
    onWrite(PLATFORM_FREEZE_WRITES, saved);
    await changeFreeze(user, 'Freeze', 'Stop');
    expect(
      await screen.findByText(
        'Saved to the platform’s freeze as version 9: frozen.',
      ),
    ).toBeInTheDocument();
  });

  it('ADW-81 says when a state that could not be refreshed was read', async () => {
    const readAt = '2026-01-03T00:00:00.000Z';
    let reads = 0;
    const user = show(() => {
      reads += 1;
      return reads === 1
        ? HttpResponse.json({ freeze: change(true, '1'), observedAt: readAt })
        : problem(503, 'unavailable');
    });
    onWrite(PLATFORM_FREEZE_WRITES, saved);
    await changeFreeze(user, 'Unfreeze', 'Fixed');
    await screen.findByText('The platform’s freeze could not be refreshed.');
    const times = screen.getAllByRole('time');
    expect(times.map((time) => time.getAttribute('datetime'))).toContain(
      readAt,
    );
  });

  it('ADW-5 says a refused state is not available', async () => {
    show(() => problem(403, 'not_available'));
    expect(
      await screen.findByText('The platform’s freeze is not available.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument();
  });
});
