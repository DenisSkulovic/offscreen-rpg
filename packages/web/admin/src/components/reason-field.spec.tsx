import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { reasonField } from '../../test/fixtures/actions';
import { ReasonField } from './reason-field';

describe('ReasonField', () => {
  it('ADW-14 ADW-27 is a required, labelled field that reports what is typed, in the direction of its own text', async () => {
    const onChange = vi.fn();
    render(
      <ReasonField
        value=""
        invalid={false}
        disabled={false}
        onChange={onChange}
      />,
    );
    expect(reasonField()).toBeRequired();
    expect(reasonField()).toHaveAttribute('dir', 'auto');
    expect(reasonField()).toHaveAccessibleDescription(
      'Recorded with the change.',
    );
    await userEvent.setup().type(reasonField(), 'x');
    expect(onChange).toHaveBeenCalledWith('x');
  });

  it('ADW-14 says why a reason cannot be recorded', () => {
    render(
      <ReasonField value=" " invalid disabled={false} onChange={vi.fn()} />,
    );
    expect(reasonField()).toBeInvalid();
    expect(reasonField()).toHaveAccessibleDescription(
      'Recorded with the change. Enter a reason: one short line of plain text.',
    );
  });
});
