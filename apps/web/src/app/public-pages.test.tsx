import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import HomePage from '../../app/page';
import SignInPage from '../../app/sign-in/page';

describe('public pages', () => {
  it('renders the homepage with sign-in link', () => {
    render(<HomePage />);
    expect(screen.getByRole('heading', { name: 'Offscreen RPG' })).toBeInTheDocument();
    expect(screen.getByText('Interactive stories and role-playing adventures.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
  });

  it('renders the sign-in page', async () => {
    const ui = await SignInPage({ searchParams: Promise.resolve({}) });
    render(ui);
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});