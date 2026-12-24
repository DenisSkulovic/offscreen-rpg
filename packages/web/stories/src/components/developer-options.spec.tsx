import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DeveloperOptions } from './developer-options';

const show = (
  offered: { inspect: boolean; scripted: boolean },
  isScripted = false,
) => {
  const onChange = vi.fn();
  render(
    <DeveloperOptions
      offered={offered}
      draft={{ inspect: false, scripted: isScripted }}
      onChange={onChange}
    />,
  );
  return onChange;
};

describe('DeveloperOptions', () => {
  it('STW-12 STW-48 STW-29 offers labelled, unticked checkboxes that report what they are turned to, from pointer and keyboard', async () => {
    const onChange = show({ inspect: true, scripted: true });
    const inspect = screen.getByRole('checkbox', {
      name: 'Inspect (developer)',
    });
    const scripted = screen.getByRole('checkbox', {
      name: 'Scripted run (developer)',
    });
    expect(inspect).not.toBeChecked();
    expect(scripted).not.toBeChecked();
    await userEvent.click(inspect);
    scripted.focus();
    await userEvent.keyboard(' ');
    expect(onChange.mock.calls).toEqual([
      [{ inspect: true }],
      [{ scripted: true }],
    ]);
    expect(screen.queryByText(/scripted model/)).not.toBeInTheDocument();
  });

  it('STW-48 says that a ticked scripted run is not live', () => {
    show({ inspect: false, scripted: true }, true);
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(screen.getByText(/not a live provider/)).toBeInTheDocument();
  });

  it('STW-12 STW-48 offers nothing where the server offers nothing', () => {
    show({ inspect: false, scripted: false });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
