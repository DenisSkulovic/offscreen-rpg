import { act, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { type ComponentProps, createElement, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startInputSchema } from '@offscreen/story-play/schemas';
import {
  ACCOUNT_TAG,
  accepted,
  catalogue,
  collectionsAnswer,
  documentAnswer,
  documentListAnswer,
  documentPage,
  documentRange,
  documentSummary,
  id,
  offers,
  OTHER_ACCOUNT_TAG,
  OWNER_TAG,
  profile,
  profilesAnswer,
  RECORD_KEY,
  refusal,
  startRecord,
  starter,
  storedRecord as stored,
  starters,
  TYPED_KEY,
} from '../../test/fixtures/api';
import {
  asksBeforeLeaving,
  closed,
  renderScoped,
  write,
} from '../../test/fixtures/render';
import { server } from '../../test/server';
import { HomeScreen } from './home-screen';
import { LaunchStatusScreen } from './launch-status-screen';
import { NewStoryScreen } from './new-story-screen';
// Loaded before the cases, so that none of them waits for its transform.
import '../components/document-text';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
const stay = vi.fn();
// Outside Next's build, the real one needs a router above it.
vi.mock('next/link', () => ({
  default: ({
    onNavigate,
    ...props
  }: ComponentProps<'a'> & {
    onNavigate?: (event: Pick<Event, 'preventDefault'>) => void;
  }) =>
    createElement('a', {
      ...props,
      onClick: (event) => {
        event.preventDefault();
        onNavigate?.({ preventDefault: stay });
      },
    }),
}));

let posts: unknown[] = [];
beforeEach(() => {
  posts = [];
  server.use(
    offers(true, false),
    profilesAnswer(catalogue()),
    http.get('*/api/dev/capabilities', () => refusal(404, 'not_found')),
    http.get('*/api/starters', () => HttpResponse.json({ items: starters() })),
    collectionsAnswer,
  );
});

const show = () =>
  renderScoped(
    <NewStoryScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />,
  );
const button = (name: string) => screen.getByRole('button', { name });
const begin = () => button('Begin');
const prompt = () =>
  screen.getByRole('textbox', { name: 'What is your story about?' });
const arrived = () => HttpResponse.json({ state: 'playable', storyId: id(3) });
/** Records the body of each start, and answers it with the next of `answers`, the last one repeating. */
const onStart = (...answers: (() => Response)[]) => {
  server.use(
    http.post('*/api/stories', async ({ request }) => {
      posts.push(await request.json());
      const answer = answers[posts.length - 1] ?? answers.at(-1) ?? accepted;
      return answer();
    }),
  );
};
const sent = (count = 1) =>
  waitFor(() => {
    expect(posts).toHaveLength(count);
  });

/** The form with a Story Prompt, once a story can be started. */
async function typed(text = 'Fish', render: () => unknown = show) {
  const user = userEvent.setup();
  render();
  await waitFor(() => {
    expect(begin()).toBeEnabled();
  });
  if (text !== '') {
    await write(user, prompt(), text);
  }
  return user;
}

describe('Beginning a story', () => {
  it('STW-16 STW-17 STW-19 STW-34 a double click records first and sends one POST with a client key', async () => {
    let storedAtPost: string | null = null;
    onStart(() => {
      storedAtPost = stored();
      return accepted();
    });
    const user = await typed('  Fish ');
    await user.dblClick(begin());
    await waitFor(() => {
      expect(push).toHaveBeenCalledTimes(1);
    });
    expect(posts).toHaveLength(1);
    const { clientKey } = startInputSchema.parse(posts[0]);
    // Exactly as typed, and nothing the participant did not choose.
    expect(posts[0]).toEqual({
      clientKey,
      mode: 'live',
      prompt: '  Fish ',
    });
    // The record is the client key and the selection, written before sending.
    expect(JSON.parse(String(storedAtPost))).toEqual(posts[0]);
    expect(push).toHaveBeenCalledWith(`/stories/starts/${clientKey}`);
    expect(stored()).toBeNull();
  });

  it('STW-11 Begin with a blank prompt sends nothing, says so at the field and focuses it, until there is a text', async () => {
    onStart();
    const user = await typed('');
    await user.click(begin());
    expect(prompt()).toHaveFocus();
    expect(prompt()).toHaveAccessibleDescription(
      /Write what your story is about/,
    );
    await user.paste('Fish');
    expect(prompt()).not.toHaveAttribute('aria-invalid');
    expect(posts).toHaveLength(0);
    expect(stored()).toBeNull();
  });

  it('STW-41 STW-21 a refusal removes the record, names its reason without an amount and keeps the text; Begin can be pressed again', async () => {
    onStart(() => refusal(503, 'writing_paused'), accepted);
    const user = await typed('My prompt');
    await user.click(begin());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Writing is paused for now. Nothing was started.',
    );
    expect(document.body).not.toHaveTextContent(/\$/);
    expect(stored()).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(prompt()).toHaveValue('My prompt');
    await user.click(begin());
    await sent(2);
    expect(posts[1]).toMatchObject({ prompt: 'My prompt' });
  });

  it('STW-34 when the offer cannot be read the form says so, and Begin works once it is read again', async () => {
    server.use(offers(false, false));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A story cannot be started right now.',
    );
    expect(begin()).toBeDisabled();
    server.use(offers(true, false));
    await userEvent.click(button('Try again'));
    await waitFor(() => {
      expect(begin()).toBeEnabled();
    });
  });

  it.fails(
    'STW-160 says before Begin that three passages are already being written',
    async () => {
      server.use(
        http.get('*/api/stories/start-offer', () =>
          refusal(409, 'steps_running'),
        ),
      );
      show();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Three passages are already being written. Wait until one of them is finished.',
      );
    },
  );

  it('STW-142 STW-143 says before anything is typed that writing is paused, keeps the form open and learns on return what changed', async () => {
    server.use(offers('writing_paused', false));
    show();
    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent('Writing is paused for now.');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(notice.compareDocumentPosition(prompt())).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(begin()).toBeDisabled();
    expect(begin()).toHaveAccessibleDescription(/Writing is paused for now/);
    await userEvent.type(prompt(), 'Fish');
    expect(prompt()).toHaveValue('Fish');
    const comeBack = () => {
      act(() => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
    };
    try {
      server.use(offers(true, false));
      comeBack();
      await waitFor(() => {
        expect(begin()).toBeEnabled();
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      server.use(offers('allowance_used_up', false));
      comeBack();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Your allowance is not enough to start a story.',
      );
      expect(begin()).toBeDisabled();
    } finally {
      focusManager.setFocused(undefined);
    }
  });

  it('STW-146 a reason said above after a refused start is not said again below, and its button gives the focus to the Story Prompt', async () => {
    onStart(() => refusal(503, 'writing_paused'));
    const user = await typed();
    await user.click(begin());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Writing is paused for now. Nothing was started.',
    );
    server.use(offers('writing_paused', false));
    try {
      act(() => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      expect(
        await screen.findByText(/after the pause is lifted/),
      ).toBeVisible();
      expect(screen.getAllByText(/Writing is paused/)).toHaveLength(1);
      server.use(offers(true, false));
      await user.click(button('Try again'));
      await waitFor(() => {
        expect(prompt()).toHaveFocus();
      });
    } finally {
      focusManager.setFocused(undefined);
    }
  });

  it('STW-12 asks for the Story Prompt alone', async () => {
    await typed('');
    expect(screen.getAllByRole('textbox')).toEqual([prompt()]);
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Pick a starter',
      'Choose a storyteller',
      'Add collections',
      'Begin',
    ]);
  });

  it('STW-16 STW-25 a start that never arrived is sent again only by the participant, with the same key and request', async () => {
    let reads = 0;
    onStart(() => HttpResponse.error(), accepted);
    server.use(
      http.get('*/api/stories/starts/:clientKey', () => {
        reads += 1;
        return HttpResponse.json({ state: 'not_found' });
      }),
    );
    const user = await typed();
    await user.click(begin());
    const again = await screen.findByRole('button', {
      name: 'Send the same start again',
    });
    expect(
      await screen.findByText(/The server has no record of that start yet/),
    ).toBeVisible();
    expect([posts.length, reads]).toEqual([1, 1]);
    expect(begin()).toBeDisabled();
    await user.dblClick(again);
    await waitFor(() => {
      expect(push).toHaveBeenCalledTimes(1);
    });
    expect(posts).toHaveLength(2);
    expect(posts[1]).toEqual(posts[0]);
    expect(stored()).toBeNull();
  });

  it('STW-18 keeps an unreadable record, sends nothing and says so', async () => {
    window.sessionStorage.setItem(RECORD_KEY, '{"nonsense":true}');
    show();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'cannot read its record',
    );
    await waitFor(() => {
      expect(screen.queryByText(/^Checking/)).not.toBeInTheDocument();
    });
    expect(begin()).toBeDisabled();
    expect(stored()).toBe('{"nonsense":true}');
  });

  it('STW-29 beginning is a named native form, submitted from the keyboard', async () => {
    onStart();
    const user = await typed();
    expect(screen.getByRole('form', { name: 'New story' })).toBeVisible();
    begin().focus();
    await user.keyboard('{Enter}');
    await sent();
  });

  it('STW-51 STW-101 a form of another account starts empty', async () => {
    const user = userEvent.setup();
    const first = show();
    await write(user, prompt(), 'Only A wrote this.');
    first.unmount();
    renderScoped(
      <NewStoryScreen
        ownerTag={'b'.repeat(32)}
        accountTag={OTHER_ACCOUNT_TAG}
      />,
    );
    expect(prompt()).toHaveValue('');
  });

  it('STW-52 asks before the page is left with a Story Prompt in the field, and not once the story was started', async () => {
    onStart();
    const user = await typed('');
    expect(asksBeforeLeaving()).toBe(false);
    await write(user, prompt(), 'Fish');
    expect(asksBeforeLeaving()).toBe(true);
    await user.click(begin());
    await waitFor(() => {
      expect(push).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(asksBeforeLeaving()).toBe(false);
    });
  });

  it('STW-52 asks before a link leads away from an unfinished prompt', async () => {
    window.sessionStorage.setItem(
      RECORD_KEY,
      JSON.stringify({
        clientKey: id(9),
        mode: 'live',
        prompt: 'Fish',
      }),
    );
    const user = userEvent.setup();
    show();
    await write(user, prompt(), 'Fish');
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    await user.click(screen.getByRole('link', { name: 'Check status' }));
    expect(confirm.mock.calls).toEqual([
      ['Your Story Prompt is not saved to your account. Leave anyway?'],
    ]);
    expect(stay).toHaveBeenCalledTimes(1);
  });

  it.todo(
    'STW-35 an unfinished prompt is saved as a draft with an honest outcome',
  );
});

describe('What the form adds to the start', () => {
  it('STW-42 a starter fills the Story Prompt, which stays editable', async () => {
    const user = await typed('');
    await user.click(button('Pick a starter'));
    await user.click(button('Lighthouse'));
    await user.click(button('Select'));
    await closed();
    expect(prompt()).toHaveValue('A keeper waits.');
    await write(user, prompt(), ' Now.');
    expect(prompt()).toHaveValue('A keeper waits. Now.');
  });

  it('STW-43 STW-12 the start names the chosen Storyteller', async () => {
    onStart();
    const user = await typed();
    await user.click(button('Choose a storyteller'));
    const dialog = within(screen.getByRole('dialog', { name: 'Storytellers' }));
    await user.click(dialog.getByText('Novelist'));
    await user.click(dialog.getByText('Select'));
    await closed();
    await user.click(begin());
    await sent();
    expect(posts[0]).toMatchObject({ profile: { id: id(1), revision: 1 } });
  });

  it('STW-14 an unavailable Storyteller is refused at its picker, until another is chosen', async () => {
    onStart(() => refusal(422, 'profile_unavailable'));
    const user = await typed();
    const choose = async (name: string) => {
      await user.click(button('Choose a storyteller'));
      await user.click(screen.getByText(name));
      await user.click(screen.getByText('Select'));
      await closed();
    };
    await choose('Novelist');
    await user.click(begin());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/unavailable.*Nothing was started/);
    // It stands before the field that follows the picker.
    expect(
      alert.compareDocumentPosition(button('Add collections')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await choose('Observer');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('STW-50 looking into a collection changes nothing that the start sends', async () => {
    server.use(
      documentListAnswer(() => documentPage([documentSummary(1)])),
      documentAnswer(() => documentRange('Text.')),
    );
    onStart();
    const user = await typed();
    await user.click(button('Add collections'));
    await user.click(
      await screen.findByRole('button', { name: 'Look inside Lore 11' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Page 1' }));
    await screen.findByText('Text.');
    await user.click(screen.getByText('Done'));
    await closed();
    await user.click(begin());
    await sent();
    expect(posts[0]).not.toHaveProperty('references.0');
  });

  it('STW-44 the start carries the attached collections', async () => {
    onStart();
    const user = await typed();
    await user.click(button('Add collections'));
    await user.click(await screen.findByRole('checkbox', { name: 'Lore 21' }));
    await user.click(screen.getByText('Done'));
    await closed();
    await user.click(begin());
    await sent();
    expect(posts[0]).toMatchObject({ references: [id(21)] });
  });

  it('STW-48 STW-72 the start carries what the developer ticked', async () => {
    server.use(
      offers(true, true),
      http.get('*/api/dev/capabilities', () =>
        HttpResponse.json({ inspect: true }),
      ),
    );
    onStart();
    const user = await typed();
    await user.click(await screen.findByRole('checkbox', { name: /^Inspect/ }));
    await user.click(await screen.findByRole('checkbox', { name: /^Script/ }));
    await user.click(begin());
    await sent();
    expect(posts[0]).toMatchObject({
      mode: 'scripted',
      inspect: true,
    });
  });

  it.each([
    { recorded: 'scripted', ticked: false },
    { recorded: 'live', ticked: true },
  ])(
    'STW-74 a refused $recorded record that was sent again is shown, and leaves the box as it was',
    async ({ recorded, ticked }) => {
      const record = {
        clientKey: id(9),
        mode: recorded,
        prompt: 'Fish',
      };
      window.sessionStorage.setItem(RECORD_KEY, JSON.stringify(record));
      server.use(offers(true, true));
      onStart(() => refusal(503, 'writing_paused'));
      show();
      const box = await screen.findByRole('checkbox');
      if (ticked) {
        await userEvent.click(box);
      }
      await userEvent.click(button('Send the same start again'));
      expect(await screen.findByText(/writing is paused/i)).toBeVisible();
      expect(posts).toEqual([record]);
      expect(box.matches('[aria-checked="true"]')).toBe(ticked);
    },
  );
});

describe('A start sent again after a reload', () => {
  /** After a reload the tab holds both: the record of the start, and what was typed. */
  const keptTyped = (typed: object) => {
    window.sessionStorage.setItem(
      TYPED_KEY,
      JSON.stringify({
        writer: ACCOUNT_TAG,
        premise: 'A tide that never turns.',
        drafts: {},
        references: [],
        ...typed,
      }),
    );
  };

  it('STW-71 leaves its Story Prompt on New Story when it is refused', async () => {
    window.sessionStorage.setItem(
      RECORD_KEY,
      JSON.stringify(startRecord(id(9), 'A tide that never turns.')),
    );
    keptTyped({});
    onStart(() => refusal(503, 'writing_paused'));
    show();
    await userEvent.click(button('Send the same start again'));
    await screen.findByText(/Writing is paused/);
    expect(prompt()).toHaveValue('A tide that never turns.');
  });

  it('STW-71 leaves its edited storyteller prompt on New Story when it is refused', async () => {
    window.sessionStorage.setItem(
      RECORD_KEY,
      JSON.stringify({
        ...startRecord(id(9)),
        profile: { id: id(1), revision: 1 },
        storytellerPrompt: 'Only rain.',
      }),
    );
    const [profile] = catalogue().items;
    keptTyped({ chosen: { profile, prompt: 'Only rain.' } });
    onStart(() => refusal(503, 'writing_paused'));
    show();
    await userEvent.click(button('Send the same start again'));
    await screen.findByText(/Writing is paused/);
    expect(screen.getByText(/prompt edited/)).toBeVisible();
  });
});

describe('A start whose answer comes after the participant left New Story', () => {
  /** Begins, leaves for the page `next` makes for that start, and lets `answer` come. */
  async function leftFor(
    next: (clientKey: string) => ReactElement,
    answer: () => Response,
  ) {
    const held = Promise.withResolvers<null>();
    server.use(
      http.get('*/api/stories', () => HttpResponse.json({ items: [] })),
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        await held.promise;
        return answer();
      }),
    );
    let rerender: (ui: ReactElement) => void = () => undefined;
    const user = await typed('Fish', () => {
      ({ rerender } = show());
    });
    await user.click(begin());
    await sent();
    rerender(next(startInputSchema.parse(posts[0]).clientKey));
    return () => {
      held.resolve(null);
    };
  }
  const paused = () => refusal(503, 'writing_paused');
  const nothingYet = () =>
    http.get('*/api/stories/starts/:clientKey', () =>
      HttpResponse.json({ state: 'not_found' }),
    );
  const status = (clientKey: string) => (
    <LaunchStatusScreen
      clientKey={clientKey}
      ownerTag={OWNER_TAG}
      accountTag={ACCOUNT_TAG}
    />
  );

  it.each([
    [
      'Home',
      () => <HomeScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />,
    ],
    [
      'New Story',
      () => (
        <NewStoryScreen
          key="again"
          ownerTag={OWNER_TAG}
          accountTag={ACCOUNT_TAG}
        />
      ),
    ],
  ])('STW-77 is refused with its reason on %s', async (_name, next) => {
    const release = await leftFor(next, paused);
    release();
    expect(
      await screen.findByText(
        'Writing is paused for now. Nothing was started.',
      ),
    ).toBeVisible();
    expect(stored()).toBeNull();
  });

  it('STW-77 on Home the refusal says which start it speaks of', async () => {
    const release = await leftFor(
      () => <HomeScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />,
      paused,
    );
    release();
    expect(
      await screen.findByText('Your last story was not started.'),
    ).toBeVisible();
  });

  it('STW-74 on New Story it speaks only for the mode it was sent in', async () => {
    server.use(offers(true, true));
    const release = await leftFor(
      () => (
        <NewStoryScreen
          key="again"
          ownerTag={OWNER_TAG}
          accountTag={ACCOUNT_TAG}
        />
      ),
      paused,
    );
    release();
    await screen.findByText(/Writing is paused/);
    await userEvent.click(await screen.findByRole('checkbox'));
    expect(screen.queryByText(/Writing is paused/)).not.toBeInTheDocument();
  });

  it('STW-71 a start refused after its form is gone leaves its text on New Story', async () => {
    const release = await leftFor(
      () => (
        <NewStoryScreen
          key="again"
          ownerTag={OWNER_TAG}
          accountTag={ACCOUNT_TAG}
        />
      ),
      paused,
    );
    release();
    await screen.findByText(/Writing is paused/);
    expect(screen.getByDisplayValue('Fish')).toBeVisible();
  });

  it('STW-77 the status screen of another start keeps its own state', async () => {
    server.use(http.get('*/api/stories/starts/:clientKey', arrived));
    const release = await leftFor(() => status(id(9)), paused);
    release();
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.getByText('Your story is ready.')).toBeVisible();
    expect(screen.queryByText(/Writing is paused/)).not.toBeInTheDocument();
  });

  it('STW-77 a refusal read on the form that sent the start is not told again', async () => {
    onStart(paused);
    server.use(
      http.get('*/api/stories', () => HttpResponse.json({ items: [] })),
    );
    let rerender: (ui: ReactElement) => void = () => undefined;
    const user = await typed('Fish', () => {
      ({ rerender } = show());
    });
    await user.click(begin());
    expect(await screen.findByText(/Writing is paused/)).toBeVisible();
    rerender(<HomeScreen ownerTag={OWNER_TAG} accountTag={ACCOUNT_TAG} />);
    expect(await screen.findByRole('link', { name: 'Begin' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('STW-77 is refused on its status screen, which no longer says that it may arrive', async () => {
    server.use(nothingYet());
    const release = await leftFor(status, paused);
    expect(await screen.findByText(/may still arrive/)).toBeVisible();
    release();
    expect(await screen.findByText(/Writing is paused/)).toBeVisible();
    expect(
      screen.queryByText(/may still arrive|not found/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Check status' }),
    ).not.toBeInTheDocument();
  });

  it('STW-49 is read again on its status screen when it arrived', async () => {
    server.use(nothingYet());
    const release = await leftFor(status, accepted);
    await screen.findByText(/may still arrive/);
    server.use(http.get('*/api/stories/starts/:clientKey', arrived));
    release();
    expect(await screen.findByText('Your story is ready.')).toBeVisible();
  });
});

describe('What the tab keeps of New Story', () => {
  const exactText = '  Fish\n\n\u{1F41F} e\u0301 ';
  const leave = async (text: string) => {
    const user = userEvent.setup();
    const first = show();
    await write(user, prompt(), text);
    first.unmount();
    return user;
  };
  /** A later session of the same account. */
  const comeBack = () =>
    renderScoped(
      <NewStoryScreen ownerTag={'b'.repeat(32)} accountTag={ACCOUNT_TAG} />,
    );
  const kept = () => window.sessionStorage.getItem(TYPED_KEY);

  it('STW-99 STW-100 the same account finds the text again, exactly as typed, under a new session', async () => {
    await leave(exactText);
    comeBack();
    expect(prompt()).toHaveValue(exactText);
  });

  it('STW-99 a field emptied keeps nothing', async () => {
    const user = userEvent.setup();
    const first = show();
    await write(user, prompt(), 'Fish');
    window.dispatchEvent(new Event('pagehide'));
    expect(kept()).toContain('Fish');
    await user.clear(prompt());
    first.unmount();
    expect(kept()).toBeNull();
  });

  it('STW-102 nothing is left once the start is accepted', async () => {
    onStart();
    const user = await typed('Fish');
    window.dispatchEvent(new Event('pagehide'));
    expect(kept()).toContain('Fish');
    await user.click(begin());
    await waitFor(() => {
      expect(push).toHaveBeenCalled();
    });
    window.dispatchEvent(new Event('pagehide'));
    expect(kept()).toBeNull();
  });

  it('STW-65 STW-99 an edited storyteller prompt is there again after New Story was left', async () => {
    const user = userEvent.setup();
    const first = show();
    await user.click(button('Choose a storyteller'));
    const edit = async () =>
      screen.findByRole('textbox', { name: 'Storyteller prompt' });
    const field = await edit();
    await user.clear(field);
    await write(user, field, 'My own voice.');
    first.unmount();
    comeBack();
    await user.click(button('Choose a storyteller'));
    expect(await edit()).toHaveValue('My own voice.');
  });

  it('STW-103 STW-52 typing goes on when the tab cannot keep the text, and leaving asks', async () => {
    const full = vi
      .spyOn(window.sessionStorage, 'setItem')
      .mockImplementation(() => {
        throw new Error('full');
      });
    const user = userEvent.setup();
    show();
    await write(user, prompt(), 'Fish');
    window.dispatchEvent(new Event('pagehide'));
    expect(prompt()).toHaveValue('Fish');
    expect(asksBeforeLeaving()).toBe(true);
    full.mockRestore();
  });

  const unresolved = () => {
    window.sessionStorage.setItem(
      RECORD_KEY,
      JSON.stringify(startRecord(id(9), 'A tide that never turns.')),
    );
  };

  it('STW-106 STW-19 a new sign-in of the same account finds its unresolved start, sends it again under its key and starts no other', async () => {
    onStart();
    unresolved();
    const sentUnder: (string | null)[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'POST') {
        sentUnder.push(request.headers.get('x-offscreen-owner'));
      }
    });
    const user = userEvent.setup();
    comeBack();
    expect(begin()).toBeDisabled();
    await user.click(button('Send the same start again'));
    await sent();
    expect(startInputSchema.parse(posts[0]).clientKey).toBe(id(9));
    expect(sentUnder).toEqual(['b'.repeat(32)]);
  });

  it('STW-106 STW-101 another account is not shown an unresolved start and cannot send it', () => {
    unresolved();
    renderScoped(
      <NewStoryScreen
        ownerTag={'b'.repeat(32)}
        accountTag={OTHER_ACCOUNT_TAG}
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'Send the same start again' }),
    ).not.toBeInTheDocument();
  });

  it('STW-103 an entry that cannot be read leaves the form empty', () => {
    window.sessionStorage.setItem(TYPED_KEY, 'not json');
    show();
    expect(prompt()).toHaveValue('');
  });
});

describe('NewStoryScreen with a prepared setup', () => {
  let listReads = 0;
  beforeEach(() => {
    listReads = 0;
    server.use(
      http.get('*/api/starters', () => {
        listReads += 1;
        return HttpResponse.json({
          items: [
            starter('harbour', 'Harbour', 'A port.', {
              hasSetup: true,
              storyteller: 'novelist',
            }),
          ],
        });
      }),
      profilesAnswer({
        ...catalogue(),
        items: [
          { ...profile(1, 'Novelist'), builtinKey: 'novelist' },
          profile(2, 'Observer'),
        ],
      }),
      http.get('*/api/starters/harbour', () =>
        HttpResponse.json({
          key: 'harbour',
          documents: [{ path: 'keeper.md', text: 'Ada.' }],
          atHand: ['keeper.md'],
        }),
      ),
    );
  });

  const select = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: /^Pick a / }));
    await screen.findByText('About Harbour');
    await user.click(button('Select'));
  };
  const choose = async () => {
    const user = userEvent.setup();
    show();
    await select(user);
    return user;
  };
  const chooseAndLeave = async () => {
    const user = userEvent.setup();
    const { unmount } = show();
    await select(user);
    await write(user, prompt(), ' Changed');
    unmount();
  };

  it('STW-149 says that it holds the setup of the selected starter', async () => {
    await choose();
    expect(screen.getAllByText(/prepared setup/i)).not.toHaveLength(0);
  });

  it('STW-151 the start names the held starter', async () => {
    const recorded: unknown[] = [];
    onStart(() => {
      recorded.push(JSON.parse(stored() ?? 'null'));
      return accepted();
    });
    const user = await choose();
    await waitFor(() => {
      expect(begin()).toBeEnabled();
    });
    await user.click(begin());
    await sent();
    expect(posts[0]).toMatchObject({ starter: 'harbour' });
    expect(recorded).toMatchObject([{ starter: 'harbour' }]);
  });

  it('STW-152 says that the setup is no longer offered', async () => {
    onStart(() => refusal(422, 'starter_unavailable'));
    const user = await choose();
    await waitFor(() => {
      expect(begin()).toBeEnabled();
    });
    await user.click(begin());
    await sent();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /no longer offered/i,
    );
  });

  it('STW-154 a spent allowance does not keep Begin from being pressed', async () => {
    server.use(offers('allowance_used_up', false));
    const user = userEvent.setup();
    show();
    // With no setup held, the refusal is said: so the offer has been read.
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your allowance is not enough to start a story.',
    );
    await select(user);
    await waitFor(
      () => {
        expect(begin()).toBeEnabled();
      },
      { timeout: 200 },
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('STW-155 says that the setup is too large for the Storyteller', async () => {
    onStart(() => refusal(409, 'setup_too_large'));
    const user = await choose();
    await waitFor(() => {
      expect(begin()).toBeEnabled();
    });
    await user.click(begin());
    await sent();
    expect(await screen.findByRole('alert')).toHaveTextContent(/too large/i);
    expect(prompt()).toHaveValue('A port.');
  });

  it('STW-148 shows the documents of the viewed starter when they are asked for', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: /^Pick a / }));
    await screen.findByText('About Harbour');
    expect(screen.queryByText('Ada.')).not.toBeInTheDocument();
    await user.click(button('Read the setup'));
    expect(await screen.findByText('Ada.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'keeper.md' })).toBeVisible();
  });

  it('STW-149 chooses the Storyteller that the starter names', async () => {
    await choose();
    expect(await screen.findByText('Storyteller: Novelist')).toBeVisible();
  });

  it('STW-149 keeps the held setup through a change of the prompt and a reload', async () => {
    await chooseAndLeave();
    show();
    expect(prompt()).toHaveValue('A port. Changed');
    expect(
      await screen.findByText('Harbour', { selector: 'bdi' }),
    ).toBeVisible();
  });

  it('STW-149 lets the held setup be removed, and then starts without it', async () => {
    onStart(accepted);
    const user = await choose();
    await user.click(button('Remove the setup'));
    expect(screen.queryByText(/prepared setup:/i)).not.toBeInTheDocument();
    expect(button('Pick a starter')).toHaveFocus();
    await waitFor(() => {
      expect(begin()).toBeEnabled();
    });
    await user.click(begin());
    await sent();
    expect(posts[0]).not.toHaveProperty('starter');
  });

  it('STW-152 reads the starters again after such a refusal', async () => {
    onStart(() => refusal(422, 'starter_unavailable'));
    const user = await choose();
    await waitFor(() => {
      expect(begin()).toBeEnabled();
    });
    const before = listReads;
    await user.click(begin());
    await waitFor(() => {
      expect(listReads).toBeGreaterThan(before);
    });
  });
});
