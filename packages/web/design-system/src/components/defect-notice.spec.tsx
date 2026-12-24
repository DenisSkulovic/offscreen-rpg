import { render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DefectNotice } from './defect-notice';

describe('DefectNotice', () => {
  it('DS-55 says what cannot be shown, and reports the defect once however often it renders', () => {
    // happy-dom has no such function.
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const defect = new TypeError('broken');
    const notice = (
      <StrictMode>
        <DefectNotice title="This text cannot be shown." error={defect} />
      </StrictMode>
    );
    render(notice).rerender(notice);
    expect(screen.getByRole('alert')).toHaveTextContent(
      /^This text cannot be shown\.$/,
    );
    expect(reportError.mock.calls).toEqual([[defect]]);
  });
});
