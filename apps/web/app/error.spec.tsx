import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openStoryPage,
  sendBeacon,
  sentReports,
} from '../test/fixtures/beacon';
import RootError from './error';

describe('root error page', () => {
  beforeEach(openStoryPage);
  it('WEB-82 has one main region and one level-one heading', () => {
    render(<RootError error={new Error('test')} retry={vi.fn()} />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('WEB-30 retries from the root error page with one retry call', async () => {
    const retry = vi.fn();
    render(<RootError error={new Error('test')} retry={retry} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('WEB-28 WEB-43 shows the digest of a failure on the server and nothing from the error itself, and reports nothing: the server recorded it', () => {
    const error = Object.assign(new Error('secret detail'), {
      digest: '1234567890',
    });
    render(<RootError error={error} retry={vi.fn()} />);
    expect(screen.queryByText(/secret detail/)).not.toBeInTheDocument();
    expect(screen.getByText('Reference: 1234567890')).toBeInTheDocument();
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it('WEB-28 reports a failure in the browser once and shows the reference its report records', async () => {
    const page = () => (
      <RootError error={new TypeError('private detail')} retry={vi.fn()} />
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
    expect(document.body).not.toHaveTextContent('private detail');
  });
});
