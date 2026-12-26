import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { must } from '../../test/must';
import { LocalTime } from './local-time';

const iso = '2026-02-01T23:30:45.000Z';

/** Prints on a server in one zone, then hydrates in a browser in another. */
function hydrate(element: ReactElement, server: string, reader: string) {
  vi.stubEnv('TZ', server);
  const container = document.createElement('div');
  container.innerHTML = renderToString(element);
  document.body.append(container);
  const time = must(container.querySelector('time'));
  const printed = time.textContent;

  vi.stubEnv('TZ', reader);
  const onRecoverableError = vi.fn();
  render(element, { container, hydrate: true, onRecoverableError });
  const kept = container.contains(time);
  return { printed, shown: time.textContent, kept, onRecoverableError };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('LocalTime', () => {
  it.each(['UTC', 'Asia/Tokyo'])(
    'DS-50 a server in %s prints UTC, and hydration moves to the zone of the reader',
    (server) => {
      const consoleError = vi.spyOn(console, 'error');
      const { printed, shown, kept, onRecoverableError } = hydrate(
        <LocalTime iso={iso} />,
        server,
        'Europe/Berlin',
      );
      expect(printed).toBe('Feb 1, 2026, 23:30 UTC');
      expect(shown).toBe('Feb 2, 2026, 00:30 GMT+1');
      expect(kept).toBe(true);
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
    },
  );

  it('DS-50 a date alone names its zone only until it is the date of the reader', () => {
    const { printed, shown, onRecoverableError } = hydrate(
      <LocalTime iso={iso} format="date" />,
      'UTC',
      'Europe/Berlin',
    );
    expect(printed).toBe('Feb 1, 2026, UTC');
    expect(shown).toBe('Feb 2, 2026');
    expect(onRecoverableError).not.toHaveBeenCalled();
  });

  it('DS-50 follows the summer time of the reader', () => {
    const { printed, shown } = hydrate(
      <LocalTime iso="2026-07-01T22:30:00.000Z" />,
      'UTC',
      'Europe/Berlin',
    );
    expect(printed).toBe('Jul 1, 2026, 22:30 UTC');
    expect(shown).toBe('Jul 2, 2026, 00:30 GMT+2');
  });

  it.each([undefined, 'Etc/Unknown'])(
    'DS-50 shows the local time of a browser that names its zone %s',
    (timeZone) => {
      const options = Intl.DateTimeFormat().resolvedOptions();
      vi.spyOn(
        Intl.DateTimeFormat.prototype,
        'resolvedOptions',
      ).mockReturnValue(Object.assign(options, { timeZone }));
      const { shown } = hydrate(
        <LocalTime iso={iso} />,
        'UTC',
        'Europe/Berlin',
      );
      expect(shown).toBe('Feb 2, 2026, 00:30 GMT+1');
    },
  );

  it('DS-50 an instant that is not valid throws', () => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    expect(() => render(<LocalTime iso="soon" />)).toThrow(RangeError);
  });

  it('DS-50 carries the exact instant', () => {
    render(<LocalTime iso={iso} data-testid="time" />);
    const time = screen.getByTestId('time');
    expect(time.tagName).toBe('TIME');
    expect(time).toHaveAttribute('datetime', iso);
  });
});
