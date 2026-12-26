import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { catalogueRead } from '../../test/fixtures/api';
import { StartControl } from './start-control';

type Props = ComponentProps<typeof StartControl>;

function show(patch: Partial<Props> = {}) {
  const onSubmit = vi.fn();
  render(
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <StartControl
        status="idle"
        blocked={false}
        ready
        offer={catalogueRead({ maximum: '1' })}
        {...patch}
      />
    </form>,
  );
  return { begin: screen.getByRole('button', { name: 'Begin' }), onSubmit };
}

describe('StartControl', () => {
  it('STW-34 STW-29 submits its form from the keyboard and shows no amount', async () => {
    const { begin, onSubmit } = show();
    begin.focus();
    await userEvent.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(document.body).not.toHaveTextContent(/\$/);
  });

  it('STW-16 STW-30 says politely that the start is being sent, keeps the focus and ignores a press', async () => {
    const { begin, onSubmit } = show({ status: 'pending' });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Starting your story.',
    );
    begin.focus();
    expect(begin).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('STW-16 cannot be pressed while no start may be sent', () => {
    expect(show({ blocked: true }).begin).toBeDisabled();
  });

  it('STW-70 cannot be pressed before there is a maximum, and says that it waits', () => {
    const { begin } = show({ ready: false, offer: catalogueRead(undefined) });
    expect(begin).toBeDisabled();
    expect(
      screen.getByText('Checking whether a story can be started.'),
    ).toBeVisible();
  });

  it('STW-70 STW-30 alerts when the offer cannot be read, and reads it again on request', async () => {
    const offer = catalogueRead(undefined, true);
    const { begin } = show({ ready: false, offer });
    expect(begin).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A story cannot be started right now.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(offer.refetch).toHaveBeenCalledTimes(1);
  });

  it('STW-70 a failed refresh of the offer changes nothing while a maximum is known', () => {
    show({ offer: catalogueRead({ maximum: '1' }, true) });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
