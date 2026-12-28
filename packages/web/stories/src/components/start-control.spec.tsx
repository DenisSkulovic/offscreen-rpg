import { onlineManager } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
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

  it('STW-34 cannot be pressed before there is a maximum, and says that it waits', () => {
    const { begin } = show({ ready: false, offer: catalogueRead(undefined) });
    expect(begin).toBeDisabled();
    expect(
      screen.getByText('Checking whether a story can be started.'),
    ).toBeVisible();
  });

  it('STW-34 STW-30 alerts when the offer cannot be read, and reads it again on request', async () => {
    const offer = catalogueRead(undefined, true);
    const { begin } = show({ ready: false, offer });
    expect(begin).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A story cannot be started right now.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(offer.refetch).toHaveBeenCalledTimes(1);
  });

  it('STW-34 STW-30 keeps "Try again" and its focus while the offer is read again', () => {
    const control = (failed: boolean) => (
      <StartControl
        status="idle"
        blocked={false}
        ready={false}
        offer={{
          ...catalogueRead(undefined, failed),
          isFetching: !failed,
        }}
      />
    );
    const { rerender } = render(control(true));
    const again = screen.getByRole('button', { name: 'Try again' });
    again.focus();
    // A query without data is pending again while it is read, and no longer an error.
    rerender(control(false));
    expect(again).toHaveFocus();
    expect(again).toHaveAttribute('aria-disabled', 'true');
  });

  it.each([
    ['known', {}],
    ['not yet read', { ready: false, offer: catalogueRead(undefined) }],
  ])(
    'STW-89 offline with the offer %s, Begin cannot be pressed and says why, until the connection is back',
    (_name, patch) => {
      onlineManager.setOnline(false);
      try {
        const { begin } = show(patch);
        expect(begin).toBeDisabled();
        expect(screen.getByRole('alert')).toHaveTextContent(
          'There is no connection. What you wrote stays here.',
        );
        expect(
          screen.queryByText('Checking whether a story can be started.'),
        ).not.toBeInTheDocument();
        act(() => {
          onlineManager.setOnline(true);
        });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      } finally {
        onlineManager.setOnline(true);
      }
    },
  );

  it.each([
    ['a start is on its way', { status: 'pending' }],
    ['another start blocks this one', { blocked: true }],
  ] as const)(
    'STW-91 offline while %s, says only that nothing can be sent',
    (_name, patch) => {
      onlineManager.setOnline(false);
      try {
        show(patch);
        expect(screen.getByRole('alert')).toHaveTextContent(
          /^There is no connection, so nothing can be sent now\.$/,
        );
      } finally {
        onlineManager.setOnline(true);
      }
    },
  );

  it('STW-34 a failed refresh of the offer changes nothing while a maximum is known', () => {
    show({ offer: catalogueRead({ maximum: '1' }, true) });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
