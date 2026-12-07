/* eslint-disable -- disposable investigation specimen, not product source */
// Is the private subtree concealed and its stream stopped while the new bootstrap is pending?
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { act, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OwnerScope } from '@repo/packages/web/authn/src/owner-scope';
import { NowScreen } from '@repo/packages/web/story-play/src/screens/now-screen';
import { OWNER, STORY, publication, view } from '@repo/packages/web/story-play/test/fixtures';
import { CandidateOwnerScope } from '../candidate/owner-scope';
import { FakeEventSource, render, wire } from './wire';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

describe.each([
  ['incumbent', OwnerScope],
  ['fence candidate', CandidateOwnerScope],
] as const)('B concealment %s', (label, Scope) => {
  it('hides the passage and closes the stream at the refusal', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    wire();
    let client!: QueryClient;
    const Grab = () => ((client = useQueryClient()), null);
    render(
      <Scope ownerTag={OWNER} reload={() => {}}>
        <Grab />
        <NowScreen storyId={STORY} userId="userA" ownerTag={OWNER} initial={view('a', publication(1, 'private passage'))} />
      </Scope>,
    );
    await act(async () => {
      await client.fetchQuery({ queryKey: ['x'], queryFn: () => Promise.reject({ status: 401 }) }).catch(() => {});
    });
    const seen = {
      passageVisible: screen.queryByText('private passage') !== null,
      openStreams: FakeEventSource.opened.filter((s) => !s.closed).length,
    };
    console.log(`OBSERVED [${label}] concealment: ${JSON.stringify(seen)}`);
    expect(seen).toEqual({ passageVisible: false, openStreams: 0 });
  });
});
