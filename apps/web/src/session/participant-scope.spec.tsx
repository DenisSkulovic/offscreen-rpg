import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ParticipantScope } from './participant-scope';

const host = vi.hoisted(() => ({
  onSignedOut: undefined as (() => void) | undefined,
  describeKept: undefined as (() => string | null) | undefined,
}));
vi.mock('@offscreen/authn-web', () => ({
  OwnerScope: ({
    children,
    ...props
  }: typeof host & { children: ReactNode }) => {
    Object.assign(host, props);
    return children;
  },
}));

const accountTag = `v1.account.${'b'.repeat(64)}`;
const entry = JSON.stringify({ writer: accountTag, premise: 'Mine.' });

describe('ParticipantScope', () => {
  it('WEB-83 gives the scope what a sign-out removes and what an ended session says', () => {
    window.sessionStorage.setItem('offscreen.typed', entry);
    render(
      <ParticipantScope ownerTag="a" accountTag={accountTag}>
        page
      </ParticipantScope>,
    );

    expect(host.describeKept?.()).toContain('kept in this tab');
    host.onSignedOut?.();

    expect(window.sessionStorage.getItem('offscreen.typed')).toBeNull();
    expect(host.describeKept?.()).toBeNull();
  });
});
