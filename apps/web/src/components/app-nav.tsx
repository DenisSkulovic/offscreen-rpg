import Link from 'next/link';
import { SignOutButton } from './sign-out-button';

const links = [
  { href: '/stories', label: 'Stories' },
  { href: '/library', label: 'Library' },
  { href: '/storytellers', label: 'Storytellers' },
  { href: '/account', label: 'Account' },
] as const;

export function AppNav() {
  return (
    <nav className="app-nav" aria-label="Main">
      {links.map(({ href, label }) => (
        <Link key={href} href={href} prefetch={false}>
          {label}
        </Link>
      ))}
      <SignOutButton />
    </nav>
  );
}