import { existsSync } from 'node:fs';
import path from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RootError from '../../app/error';
import NotFound from '../../app/not-found';
import HomePage from '../../app/page';
import SignInPage from '../../app/sign-in/page';

describe('public pages', () => {
  afterEach(cleanup);

  it('renders the homepage with sign-in link', () => {
    render(<HomePage />);
    expect(
      screen.getByRole('heading', { name: 'Storyhand' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Co-create any story you want with a writer.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/sign-in',
    );
  });

  it('WEB-3 the not-found page links home', () => {
    render(<NotFound />);
    expect(screen.getByRole('link', { name: 'Return home' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('WEB-15 mounts the sign-in screen and flags only the exact error value', async () => {
    render(await SignInPage({ searchParams: Promise.resolve({}) }));
    expect(
      screen.getByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    render(
      await SignInPage({ searchParams: Promise.resolve({ error: 'signin' }) }),
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    cleanup();
    render(
      await SignInPage({ searchParams: Promise.resolve({ error: 'other' }) }),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('WEB-30 retries from the root error page with one reset call', async () => {
    const reset = vi.fn();
    render(<RootError error={new Error('test')} reset={reset} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('WEB-28 shows the error reference and nothing from the error itself', () => {
    const error = Object.assign(new Error('secret detail'), {
      digest: '1234567890',
    });
    render(<RootError error={error} reset={vi.fn()} />);
    expect(screen.queryByText(/secret detail/)).toBeNull();
    expect(screen.getByText(/1234567890/)).toBeInTheDocument();
  });

  it('WEB-28 a failure without a reference shows no reference and nothing from the error', () => {
    render(<RootError error={new Error('secret detail')} reset={vi.fn()} />);
    expect(screen.queryByText(/secret detail/)).toBeNull();
    expect(screen.queryByText(/Reference/)).toBeNull();
  });

  it('WEB-29 a failing root layout still gets an error page with retry', async () => {
    const file = path.resolve(__dirname, '../../app/global-error.tsx');
    expect(existsSync(file)).toBe(true);
    const { default: GlobalError } = (await import(
      /* @vite-ignore */ file
    )) as {
      default: (props: { error: Error; reset: () => void }) => React.ReactNode;
    };
    const reset = vi.fn();
    render(<>{GlobalError({ error: new Error('x'), reset })}</>);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
