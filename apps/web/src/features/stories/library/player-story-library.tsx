'use client';

import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type MouseEvent,
} from 'react';
import { Action } from '@/src/shared/ui/action';
import { SystemNotice } from '@/src/shared/ui/system-notice';
import { useDraftList } from './draft-list';
import { useLiveStoryList } from './live-story-list';
import '../stories-library.css';
import './player-story-library.css';

const COLLECTION_HASH = '#my-stories';

function subscribeHash(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener('popstate', onChange);
  };
}

function useCollectionMode(): boolean {
  return useSyncExternalStore(
    subscribeHash,
    () => window.location.hash === COLLECTION_HASH,
    () => false,
  );
}

type ListView<T> = {
  items: T[];
  hasNextPage: boolean;
  error: boolean;
  pending: boolean;
  /** Success with no further page: the only state that may assert a count. */
  complete: boolean;
};

function viewOf<T>(
  items: T[],
  q: { hasNextPage: boolean; error: unknown; isPending: boolean },
): ListView<T> {
  const error = Boolean(q.error);
  return {
    items,
    hasNextPage: q.hasNextPage,
    error,
    pending: q.isPending,
    complete: !q.isPending && !error && !q.hasNextPage,
  };
}

/** Focus the first row appended after an explicit load-next request. */
function useFocusFirstNew(count: number) {
  const root = useRef<HTMLUListElement | null>(null);
  const requestedFrom = useRef<number | null>(null);
  useEffect(() => {
    const from = requestedFrom.current;
    if (from === null || count <= from) return;
    requestedFrom.current = null;
    root.current?.querySelectorAll<HTMLElement>('[data-open]')[from]?.focus();
  }, [count]);
  return {
    root,
    request: () => {
      requestedFrom.current = count;
    },
  };
}

export function PlayerStoryLibrary({ viewerId }: { viewerId: string }) {
  const live = useLiveStoryList(viewerId);
  const drafts = useDraftList(viewerId);
  const collection = useCollectionMode();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const explicitSwitch = useRef(false);

  useEffect(() => {
    if (!explicitSwitch.current) return;
    explicitSwitch.current = false;
    // After the browser's own fragment-navigation focus steps (see PlayerStoryFrame).
    const timer = window.setTimeout(() => headingRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [collection]);

  const stories = viewOf(live.items, live.query);
  const draftView = viewOf(drafts.items, drafts.query);
  const liveFocus = useFocusFirstNew(stories.items.length);
  const draftFocus = useFocusFirstNew(draftView.items.length);

  return (
    <div className="stories-library player-story-library">
      <nav className="player-story-library__modes" aria-label="Stories">
        <a
          href="#"
          aria-current={collection ? undefined : 'page'}
          onClick={() => {
            explicitSwitch.current = true;
          }}
        >
          Home
        </a>
        <a
          href={COLLECTION_HASH}
          aria-current={collection ? 'page' : undefined}
          onClick={() => {
            explicitSwitch.current = true;
          }}
        >
          My stories
        </a>
      </nav>
      {collection ? (
        <section aria-labelledby="psl-collection-heading">
          <h1
            id="psl-collection-heading"
            ref={headingRef}
            tabIndex={-1}
            className="stories-library__title"
          >
            My stories
          </h1>
          <div className="stories-library__actions">
            <Action kind="link" variant="primary" href="/stories/new">
              New story
            </Action>
          </div>
          <section aria-label="Live stories">
            <h2 className="stories-library__section-heading">Stories</h2>
            {stories.complete && stories.items.length === 0 ? (
              <p className="stories-library__empty">No stories yet.</p>
            ) : null}
            {stories.items.length > 0 ? (
              <ul className="stories-library__list" ref={liveFocus.root}>
                {stories.items.map((story) => (
                  <li className="player-story-library__row" key={story.id}>
                    <span className="stories-library__story-title">
                      {story.title}
                    </span>
                    {story.storyteller?.name ? (
                      <span className="stories-library__meta">
                        {story.storyteller.name}
                      </span>
                    ) : null}
                    <Action
                      kind="link"
                      variant="secondary"
                      href={`/play/${story.id}`}
                      prefetch={false}
                      aria-label={`Open ${story.title}`}
                      data-open=""
                    >
                      Open
                    </Action>
                  </li>
                ))}
              </ul>
            ) : null}
            <ListStatus
              view={stories}
              noun="stories"
              onRetry={() => void live.query.refetch()}
            />
            {stories.hasNextPage ? (
              <Action
                kind="button"
                variant="quiet"
                pending={live.query.isFetchingNextPage}
                onClick={() => {
                  liveFocus.request();
                  void live.loadNext();
                }}
              >
                Older stories
              </Action>
            ) : null}
          </section>
          <section aria-label="Story drafts">
            <h2 className="stories-library__section-heading">Drafts</h2>
            {draftView.complete && draftView.items.length === 0 ? (
              <p className="stories-library__empty">No drafts yet.</p>
            ) : null}
            {draftView.items.length > 0 ? (
              <ul className="stories-library__list" ref={draftFocus.root}>
                {draftView.items.map((draft) => {
                  const title = draft.title.trim() || 'Untitled draft';
                  return (
                    <li className="player-story-library__row" key={draft.id}>
                      <span className="stories-library__story-title">
                        {title}
                      </span>
                      <Action
                        kind="link"
                        variant="secondary"
                        href={`/stories/${draft.id}`}
                        prefetch={false}
                        aria-label={`Open draft ${title}`}
                        data-open=""
                      >
                        Open
                      </Action>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <ListStatus
              view={draftView}
              noun="drafts"
              onRetry={() => void drafts.query.refetch()}
            />
            {draftView.hasNextPage ? (
              <Action
                kind="button"
                variant="quiet"
                pending={drafts.query.isFetchingNextPage}
                onClick={() => {
                  draftFocus.request();
                  void drafts.loadNext();
                }}
              >
                More drafts
              </Action>
            ) : null}
          </section>
        </section>
      ) : (
        <section aria-labelledby="psl-home-heading">
          <h1
            id="psl-home-heading"
            ref={headingRef}
            tabIndex={-1}
            className="stories-library__title"
          >
            Home
          </h1>
          <HomeNext
            stories={stories}
            drafts={draftView}
            onChoose={(e) => {
              if (
                e.button !== 0 ||
                e.metaKey ||
                e.ctrlKey ||
                e.shiftKey ||
                e.altKey
              )
                return;
              explicitSwitch.current = true;
            }}
          />
          <div className="stories-library__actions">
            <Action kind="link" variant="secondary" href="/stories/new">
              New story
            </Action>
            <Action kind="link" variant="quiet" href="/demo">
              Try the public preview
            </Action>
          </div>
        </section>
      )}
    </div>
  );
}

function ListStatus({
  view,
  noun,
  onRetry,
}: {
  view: ListView<unknown>;
  noun: string;
  onRetry: () => void;
}) {
  if (view.error) {
    return (
      <SystemNotice
        tone="error"
        action={
          <Action kind="button" variant="quiet" onClick={onRetry}>
            Try again
          </Action>
        }
      >
        {view.items.length > 0
          ? `More ${noun} could not be loaded. Showing what is already here.`
          : `Your ${noun} could not be loaded.`}
      </SystemNotice>
    );
  }
  if (view.pending && view.items.length === 0) {
    return <SystemNotice tone="attention">Loading {noun}.</SystemNotice>;
  }
  return null;
}

function HomeNext({
  stories,
  drafts,
  onChoose,
}: {
  stories: ListView<{ id: string; title: string }>;
  drafts: ListView<{ id: string; title: string }>;
  onChoose: (e: MouseEvent<HTMLAnchorElement>) => void;
}) {
  // Same-document mode switch: a native anchor (Next Link would not fire the
  // hashchange/popstate the collection mode subscribes to).
  const choose = (
    <a
      href={COLLECTION_HASH}
      className="action"
      data-variant="primary"
      onClick={onChoose}
    >
      Choose
    </a>
  );
  if (stories.items.length > 0) {
    if (stories.complete && stories.items.length === 1) {
      const only = stories.items[0]!;
      return (
        <div className="player-story-library__next">
          <p className="stories-library__meta">{only.title}</p>
          <Action
            kind="link"
            variant="primary"
            href={`/play/${only.id}`}
            prefetch={false}
          >
            Continue
          </Action>
        </div>
      );
    }
    return <div className="player-story-library__next">{choose}</div>;
  }
  if (stories.error) {
    return (
      <SystemNotice tone="error">
        Your stories could not be loaded.
      </SystemNotice>
    );
  }
  if (stories.pending) {
    return <SystemNotice tone="attention">Loading stories.</SystemNotice>;
  }
  // Stories verified empty and complete.
  if (drafts.items.length > 0) {
    if (drafts.complete && drafts.items.length === 1) {
      const only = drafts.items[0]!;
      return (
        <div className="player-story-library__next">
          <p className="stories-library__meta">
            {only.title.trim() || 'Untitled draft'}
          </p>
          <Action
            kind="link"
            variant="primary"
            href={`/stories/${only.id}`}
            prefetch={false}
          >
            Resume draft
          </Action>
        </div>
      );
    }
    return <div className="player-story-library__next">{choose}</div>;
  }
  if (drafts.error) {
    return (
      <SystemNotice tone="error">Your drafts could not be loaded.</SystemNotice>
    );
  }
  if (drafts.pending) {
    return <SystemNotice tone="attention">Loading drafts.</SystemNotice>;
  }
  return (
    <div className="player-story-library__next">
      <Action kind="link" variant="primary" href="/stories/new">
        Begin
      </Action>
    </div>
  );
}
