import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ARCHIVE } from '../../test/fixtures/archive';
import { navigate, visit, WithRouter } from '../../test/fixtures/render';
import { SelectionLink } from './selection-link';

const HREF = `${ARCHIVE}?passage=1`;

function show(current = false) {
  visit('?passage=2');
  render(
    <SelectionLink href={HREF} current={current}>
      Version from passage 1
    </SelectionLink>,
    { wrapper: WithRouter },
  );
  return screen.getByRole('link', { name: 'Version from passage 1' });
}

describe('selection link', () => {
  it('LW-8 a plain click only adds a history entry for its address, and asks the server for nothing', async () => {
    const link = show();
    const entries = window.history.length;
    await userEvent.click(link);
    expect(window.location.search).toBe('?passage=1');
    expect(window.history.length).toBe(entries + 1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('LW-8 LW-17 Enter on the focused link does the same', async () => {
    show().focus();
    await userEvent.keyboard('{Enter}');
    expect(window.location.search).toBe('?passage=1');
  });

  it.each(['Meta', 'Control', 'Shift', 'Alt'])(
    'LW-7 leaves a click with %s to the browser',
    async (key) => {
      const user = userEvent.setup();
      const link = show();
      let prevented: boolean | undefined;
      // Runs after the link's own handler; stops happy-dom from following the address.
      const after = (event: Event) => {
        prevented = event.defaultPrevented;
        event.preventDefault();
      };
      window.addEventListener('click', after);
      await user.keyboard(`{${key}>}`);
      await user.click(link);
      window.removeEventListener('click', after);
      expect(prevented).toBe(false);
      expect(window.location.search).toBe('?passage=2');
      expect(link).toHaveAttribute('href', HREF);
    },
  );

  it('LW-32 marks the current selection as current, and no other', () => {
    expect(show(true)).toHaveAttribute('aria-current', 'true');
  });

  it('LW-32 does not mark another selection', () => {
    expect(show()).not.toHaveAttribute('aria-current');
  });
});
