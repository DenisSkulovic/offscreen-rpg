import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openStoryPage,
  sendBeacon,
  sentReports,
} from '../test/fixtures/beacon';
import RootError from './error';

describe('root error page', () => {
  beforeEach(openStoryPage);
  afterEach(cleanup);

  it('WEB-30 retries from the root error page with one reset call', async () => {
    const reset = vi.fn();
    render(<RootError error={new Error('test')} reset={reset} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('WEB-28 WEB-43 shows the digest of a failure on the server and nothing from the error itself, and reports nothing: the server recorded it', () => {
    const error = Object.assign(new Error('secret detail'), {
      digest: '1234567890',
    });
    render(<RootError error={error} reset={vi.fn()} />);
    expect(screen.queryByText(/secret detail/)).toBeNull();
    expect(screen.getByText('Reference: 1234567890')).toBeInTheDocument();
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it('WEB-28 reports a failure in the browser once and shows the reference its report records', async () => {
    const page = () => (
      <RootError error={new TypeError('private detail')} reset={vi.fn()} />
    );
    const { rerender } = render(page());
    rerender(page());
    const reports = await sentReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      type: 'error',
      errorClass: 'TypeError',
      route: '/stories/[storyId]',
    });
    expect(
      screen.getByText(`Reference: ${String(reports[0]?.reference)}`),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('private detail');
  });
});
