import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OBSERVED } from '../../test/fixtures/usage';
import { LocalTime } from './local-time';

describe('LocalTime', () => {
  it("ADW-10 shows an instant in the operator's local date and time, keeping the reported one", () => {
    const shown = render(<LocalTime iso={OBSERVED} />).container.querySelector(
      'time',
    );
    expect(shown).toHaveAttribute('datetime', OBSERVED);
    expect(shown).toHaveTextContent(
      new Date(OBSERVED).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'long',
      }),
    );
    expect(shown).not.toHaveTextContent(OBSERVED);
  });
});
