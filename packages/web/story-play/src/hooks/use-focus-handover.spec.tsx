import { render, screen } from '@testing-library/react';
import { type RefObject, StrictMode } from 'react';
import { describe, expect, it, onTestFinished } from 'vitest';
import { useFocusHandover } from './use-focus-handover';

function Control({ to }: { to: RefObject<HTMLElement | null> }) {
  const ref = useFocusHandover<HTMLButtonElement>(to);
  return (
    <button type="button" ref={ref}>
      Go
    </button>
  );
}

function page(shown: boolean, to: RefObject<HTMLElement | null>) {
  return (
    <StrictMode>
      <input aria-label="Elsewhere" />
      {shown && <Control to={to} />}
    </StrictMode>
  );
}

function target() {
  const element = document.body.appendChild(document.createElement('h2'));
  element.tabIndex = -1;
  // Files share one page, and the cleanup only removes what was rendered.
  onTestFinished(() => {
    element.remove();
  });
  return { current: element };
}

describe('useFocusHandover', () => {
  it('SPW-27 gives the focus of a withdrawn control to the target', () => {
    const to = target();
    const { rerender } = render(page(true, to));
    screen.getByRole('button').focus();
    rerender(page(false, to));
    expect(to.current).toHaveFocus();
  });

  it('SPW-27 leaves the focus where it is when the control does not hold it', () => {
    const to = target();
    const { rerender } = render(page(true, to));
    screen.getByRole('textbox').focus();
    rerender(page(false, to));
    expect(screen.getByRole('textbox')).toHaveFocus();
  });
});
