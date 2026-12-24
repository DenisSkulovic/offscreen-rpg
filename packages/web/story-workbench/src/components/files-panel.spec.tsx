import type { InspectionSteps } from '@offscreen/story-play/schemas';
import { useInfiniteQuery } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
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
import { click, renderWithClient, text } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { chosenAttempt, listAttempts } from '../attempts';
import { changesOptions } from '../queries';
import { FilesPanel } from './files-panel';

type Panel = Parameters<typeof FilesPanel>[0];
type Given = Omit<Panel, 'changes' | 'attempts' | 'chosen'> & {
  steps: InspectionSteps | undefined;
  picked: string | undefined;
};

const given = (more: Partial<Given> = {}): Given => ({
  steps: steps('one'),
  loading: false,
  failed: false,
  onRetry: vi.fn(() => Promise.resolve()),
  picked: undefined,
  ...more,
});

/** The panel with a real changes read, as the session hands it one. */
function WithChanges({ steps, picked, ...rest }: Readonly<Given>) {
  const attempts = steps && listAttempts(steps);
  const chosen = attempts && chosenAttempt(attempts, picked);
  const changes = useInfiniteQuery(changesOptions(OWNER_TAG, STORY, 1));
  return createElement(FilesPanel, { ...rest, attempts, chosen, changes });
}

function show(more: Partial<Given> = {}) {
  const props = given(more);
  if (!server.listHandlers().length) {
    server.use(http.get(CHANGES_PATH, () => HttpResponse.json({ items: [] })));
  }
  renderWithClient(<WithChanges {...props} />);
  return props;
}

const changesRegion = () =>
  screen.getByRole('region', { name: 'Library changes' });

describe('FilesPanel', () => {
  it('SWB-16 announces that it is loading', () => {
    show({ steps: undefined, loading: true });
    expect(screen.getByRole('status')).toHaveTextContent('Loading the files');
  });

  it('SWB-16 a failed read is an alert with a retry that hides the earlier rows', async () => {
    const { onRetry } = show({ failed: true });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Files could not be read.',
    );
    expect(screen.queryByText('one-draft')).not.toBeInTheDocument();
    await click('Try again');
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('SWB-12 says there are no files for a story without an attempt', () => {
    show({ steps: [] });
    expect(screen.getByText('There are no files to show yet.')).toBeVisible();
  });

  it('SWB-15 shows published documents and workspace files as listed', () => {
    show();
    expect(screen.getByText('notes/a.md (version 3)')).toBeVisible();
    expect(screen.getByText('draft.md (revision 2)')).toBeVisible();
    expect(screen.getByText('one-draft')).toBeVisible();
  });

  it('SWB-15 shows the workspace difference of a revision', () => {
    show();
    expect(screen.getByLabelText('Difference of draft.md')).toHaveTextContent(
      '- old line',
    );
  });

  it('SWB-12 names an attempt that published nothing and a step that wrote no file', () => {
    show({
      steps: steps('one', {
        attempts: [attempt(LATEST, 'published', 'x', { published: [] })],
        workspace: [],
      }),
    });
    expect(
      screen.getByText('This attempt published no document.'),
    ).toBeVisible();
    expect(
      screen.getByText('This step wrote no workspace file.'),
    ).toBeVisible();
  });

  it('SWB-12 names withheld workspace text and a difference that is not there', () => {
    show({
      steps: steps('one', {
        workspace: [
          {
            path: 'gone.md',
            revision: 1,
            text: '',
            content: 'erased',
            diff: null,
          },
          {
            path: 'long.md',
            revision: 1,
            text: '<b>long</b>',
            content: 'present',
            diff: null,
          },
        ],
      }),
    });
    expect(screen.getByText('erased')).toBeVisible();
    expect(screen.getByText('<b>long</b>')).toBeVisible();
    expect(
      screen.getByText(
        'Difference unavailable: the text is too long to compare.',
      ),
    ).toBeVisible();
    expect(document.querySelector('b')).toBeNull();
  });

  it('SWB-12 says a step with no passage published none', () => {
    show({ steps: [step('one', { passage: null })] });
    expect(
      within(changesRegion()).getByText('This step has published no passage.'),
    ).toBeVisible();
  });

  it('SWB-15 lists the passage changes, pages them, and says bodies are unavailable', async () => {
    pagedChanges();
    show();
    expect(await text('added: a.md')).toBeVisible();
    expect(
      screen.getByText(/Document bodies and differences: unavailable/),
    ).toBeVisible();
    await click('More Library changes');
    expect(await text('removed: b.md')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'More Library changes' }),
    ).not.toBeInTheDocument();
  });

  it('SWB-15 names both paths of a renamed document, literally', async () => {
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
    expect(await text('replaced: <i>new</i>.md (was old.md)')).toBeVisible();
    expect(document.querySelector('i')).toBeNull();
  });

  it('SWB-16 the changes read shows loading, then empty', async () => {
    show();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading the Library changes',
    );
    expect(await text('No Library document changed.')).toBeVisible();
  });

  it('SWB-16 a failed changes read is an alert with a retry', async () => {
    let fail = true;
    server.use(
      http.get(CHANGES_PATH, () =>
        fail
          ? HttpResponse.json({ code: 'x' }, { status: 503 })
          : HttpResponse.json({ items: [] }),
      ),
    );
    show();
    expect(await within(changesRegion()).findByRole('alert')).toHaveTextContent(
      'Library changes could not be read.',
    );
    fail = false;
    await click('Try again');
    expect(await text('No Library document changed.')).toBeVisible();
  });
});
