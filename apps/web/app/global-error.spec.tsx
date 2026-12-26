import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openStoryPage,
  sendBeacon,
  sentReports,
} from '../test/fixtures/beacon';
import GlobalError from './global-error';

describe('root layout error page', () => {
  beforeEach(openStoryPage);
  it('WEB-82 has one main region and one level-one heading', () => {
    render(<GlobalError error={new Error('x')} retry={vi.fn()} />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('WEB-29 a failing root layout still gets an error page with retry', async () => {
    const retry = vi.fn();
    render(<GlobalError error={new Error('x')} retry={retry} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('WEB-28 WEB-43 shows the digest of a failure on the server and nothing from the error itself, and reports nothing: the server recorded it', () => {
    const error = Object.assign(new Error('secret detail'), {
      digest: '1234567890',
    });
    render(<GlobalError error={error} retry={vi.fn()} />);
    expect(screen.queryByText(/secret detail/)).not.toBeInTheDocument();
    expect(screen.getByText('Reference: 1234567890')).toBeInTheDocument();
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it('WEB-31 WEB-32 is its own document, in English and with a title naming Storyhand', () => {
    const html = renderToStaticMarkup(
      <GlobalError error={new Error('x')} retry={vi.fn()} />,
    );
    expect(html).toMatch(/^<html lang="en">/);
    expect(html).toMatch(/<title>[^<]+ · Storyhand<\/title>/);
  });

  it('WEB-28 reports a failure in the browser once and shows the reference its report records', async () => {
    const page = () => (
      <GlobalError error={new TypeError('private detail')} retry={vi.fn()} />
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
