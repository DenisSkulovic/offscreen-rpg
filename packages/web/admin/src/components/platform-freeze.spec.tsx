import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { findDialog, findFreezeButton } from '../../test/fixtures/actions';
import { problem } from '../../test/fixtures/answers';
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
  it('ADW-35 the platform’s unfreeze dialog says that frozen accounts stay frozen', async () => {
    const user = show(() =>
      HttpResponse.json({ freeze: change(true, '1'), observedAt: OBSERVED }),
    );
    await user.click(await findFreezeButton('Unfreeze'));
    expect(await findDialog('Unfreeze')).toHaveTextContent(
      /except for accounts that are frozen themselves/,
    );
  });

  it('ADW-9 ADW-35 shows a failed read as such, with a retry and no change on offer', async () => {
    show(() => problem(503, 'unavailable'));
    expect(
      await screen.findByText(
        'The platform’s freeze could not be read right now.',
      ),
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

  it('ADW-5 ADW-35 says a refused state is not available', async () => {
    show(() => problem(403, 'not_available'));
    expect(
      await screen.findByText('The platform’s freeze is not available.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument();
  });
});
