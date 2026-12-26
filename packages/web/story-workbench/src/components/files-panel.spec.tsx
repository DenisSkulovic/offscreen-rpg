import type { InspectionSteps } from '@offscreen/story-play/schemas';
import { useInfiniteQuery } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { CHANGES_PATH, pagedChanges } from '../../test/fixtures/api';
import {
  attempt,
  id,
  LATEST,
  OWNER_TAG,
  step,
  steps,
  STORY,
} from '../../test/fixtures/evidence';
import {
  click,
  line,
  renderWithClient,
  text,
} from '../../test/fixtures/render';
import { server } from '../../test/server';
import { chosenAttempt, listAttempts } from '../attempts';
import { changesOptions } from '../queries';
import { FilesPanel } from './files-panel';

/** The panel for the latest attempt with a real changes read, as the session hands it one. */
function WithChanges({
  steps,
  passage = 1,
}: {
  steps: InspectionSteps;
  passage?: number;
}) {
  const chosen = chosenAttempt(listAttempts(steps), undefined);
  const changes = useInfiniteQuery(changesOptions(OWNER_TAG, STORY, passage));
  return <FilesPanel chosen={chosen} changes={changes} />;
}

function show(shown = steps('one')) {
  if (server.listHandlers().length === 0) {
    server.use(http.get(CHANGES_PATH, () => HttpResponse.json({ items: [] })));
  }
  return renderWithClient(<WithChanges steps={shown} />);
}

const changesRegion = () =>
  screen.getByRole('region', { name: 'Library changes' });

describe('FilesPanel', () => {
  it('SWB-12 says there are no files for a story without an attempt', () => {
    show([]);
    expect(screen.getByText('There are no files to show yet.')).toBeVisible();
  });

  it('SWB-14 SWB-32 lists published documents and workspace files, names and text in their own direction', async () => {
    show();
    expect(await line('notes/a.md (version 3)')).toBeVisible();
    expect(await line('draft.md (revision 2)')).toBeVisible();
    for (const written of ['notes/a.md', 'draft.md', 'one-draft']) {
      expect(screen.getByText(written)).toHaveAttribute('dir', 'auto');
    }
  });

  it('SWB-32 shows the workspace difference of a revision', () => {
    show();
    expect(screen.getByLabelText('Difference of draft.md')).toHaveTextContent(
      '- old line',
    );
  });

  it('SWB-12 names an attempt that published nothing and a step that wrote no file', () => {
    show(
      steps('one', {
        attempts: [attempt(LATEST, 'published', 'x', { published: [] })],
        workspace: [],
      }),
    );
    expect(
      screen.getByText('This attempt published no document.'),
    ).toBeVisible();
    expect(
      screen.getByText('This step wrote no workspace file.'),
    ).toBeVisible();
  });

  it('SWB-12 names workspace text and a difference that are not there', () => {
    const file = { revision: 1, diff: null };
    show(
      steps('one', {
        workspace: [
          { ...file, path: 'gone.md', text: '', content: 'erased' },
          { ...file, path: 'long.md', text: 'long', content: 'present' },
        ],
      }),
    );
    expect(screen.getByText('erased')).toBeVisible();
    expect(screen.getByText('long')).toBeVisible();
    expect(
      screen.getAllByText(
        'Difference unavailable: the text is too long to compare.',
      ),
    ).toHaveLength(1);
  });

  it('SWB-40 reading more changes keeps the rows and the focus, and takes no second press', async () => {
    const more = Promise.withResolvers<undefined>();
    let asked = 0;
    const [added, removed] = [71, 72].map((n) => ({
      documentId: id(n),
      kind: 'added',
      before: null,
      after: `${String(n)}.md`,
    }));
    server.use(
      http.get(CHANGES_PATH, async ({ request }) => {
        if (!new URL(request.url).searchParams.has('cursor')) {
          return HttpResponse.json({ items: [added], next: id(71) });
        }
        asked += 1;
        await more.promise;
        return HttpResponse.json({ items: [removed] });
      }),
    );
    show();
    await line('added: 71.md');
    await click('More Library changes');
    const button = await screen.findByRole('button', {
      name: /More Library changes/,
    });
    await waitFor(() => {
      expect(button).toHaveAttribute('aria-disabled', 'true');
    });
    expect(button).toHaveFocus();
    await userEvent.click(button);
    expect(await line('added: 71.md')).toBeVisible();
    more.resolve(undefined);
    expect(await line('added: 72.md')).toBeVisible();
    expect(asked).toBe(1);
  });

  it('SWB-40 when the last page removes the button, the focus goes to the heading', async () => {
    pagedChanges();
    show();
    await line('added: a.md');
    await click('More Library changes');
    await line('removed: b.md');
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Library changes' }),
      ).toHaveFocus();
    });
  });

  it('SWB-39 a further page that fails keeps the earlier rows and says so', async () => {
    server.use(
      http.get(CHANGES_PATH, ({ request }) =>
        new URL(request.url).searchParams.has('cursor')
          ? HttpResponse.json({ code: 'x' }, { status: 503 })
          : HttpResponse.json({
              items: [
                {
                  documentId: id(71),
                  kind: 'added',
                  before: null,
                  after: 'a.md',
                },
              ],
              next: id(71),
            }),
      ),
    );
    show();
    await line('added: a.md');
    await click('More Library changes');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'More Library changes could not be read.',
    );
    expect(await line('added: a.md')).toBeVisible();
  });

  it('SWB-12 says a step with no passage published none', () => {
    show([step('one', { passage: null })]);
    expect(
      within(changesRegion()).getByText('This step has published no passage.'),
    ).toBeVisible();
  });

  it('SWB-15 SWB-32 lists the passage changes, pages them, and says bodies are unavailable', async () => {
    pagedChanges();
    show();
    expect(await line('added: a.md')).toBeVisible();
    expect(
      screen.getByText(/Document bodies and differences: unavailable/),
    ).toBeVisible();
    await click('More Library changes');
    expect(await line('removed: b.md')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'More Library changes' }),
    ).not.toBeInTheDocument();
  });

  it('SWB-16 the changes of another passage start at loading', async () => {
    server.use(
      http.get(CHANGES_PATH, () =>
        HttpResponse.json({ code: 'x' }, { status: 503 }),
      ),
    );
    const view = show();
    await screen.findByRole('alert');
    server.use(http.get(CHANGES_PATH, () => delay('infinite')));
    view.rerender(
      <WithChanges steps={[step('one', { passage: 2 })]} passage={2} />,
    );
    expect(await text('Loading the Library changes')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('SWB-14 SWB-32 names both paths of a renamed document, literally', async () => {
    server.use(
      http.get(CHANGES_PATH, () =>
        HttpResponse.json({
          items: [
            {
              documentId: id(73),
              kind: 'replaced',
              before: 'old.md',
              after: '<i>new</i>.md',
            },
          ],
        }),
      ),
    );
    show();
    expect(await line('replaced: <i>new</i>.md (was old.md)')).toBeVisible();
    expect(document.querySelector('i')).toBeNull();
  });

  it('SWB-16 the changes read shows loading, then empty', async () => {
    show();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading the Library changes',
    );
    expect(await text('No Library document changed.')).toBeVisible();
  });

  it('SWB-16 a failed changes read is an alert with a retry, which keeps the focus while it reads', async () => {
    server.use(
      http.get(CHANGES_PATH, () =>
        HttpResponse.json({ code: 'x' }, { status: 503 }),
      ),
    );
    show();
    expect(await within(changesRegion()).findByRole('alert')).toHaveTextContent(
      'Library changes could not be read.',
    );
    server.use(http.get(CHANGES_PATH, () => delay('infinite')));
    const again = screen.getByRole('button', { name: 'Try again' });
    await click('Try again');
    await waitFor(() => {
      expect(again).toHaveAttribute('aria-disabled', 'true');
    });
    expect(again).toHaveFocus();
  });
});
