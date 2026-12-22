// Specification: the proposal and the publication of a passage
// (SP-61 to SP-63, SP-80 to SP-85, SP-170, SP-171, SP-175).
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
import { and, eq } from 'drizzle-orm';
import { storyToolCall } from '../../../src/db/tables/records.js';
import { answerOf } from '../../../src/workspace/tool-results.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import {
  call,
  provision,
  submitting,
  tools,
  type Harness,
  type Participant,
  type ScriptedStep,
  type ScriptedStoryteller,
} from '../harness.js';
import { isRefusal, type Proposal, type Result } from '../target.js';

const PROMPT = 'A lighthouse keeper finds a door in the cliff.';

function admitted<T extends object>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused with ${result.refused}`);
  }
  return result;
}

function attemptStartedSince(h: Harness, count: number): string {
  assert.equal(h.started.length, count + 1, 'exactly one attempt was started');
  const id = h.started[count];
  if (id === undefined) {
    assert.fail('no attempt was started');
  }
  return id;
}

/** Starts a scripted prompt story; the attempt is started but not yet run. */
async function begin(h: Harness, owner: Participant) {
  const count = h.started.length;
  const started = admitted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      prompt: PROMPT,
    }),
  );
  return { storyId: started.storyId, attemptId: attemptStartedSince(h, count) };
}

async function openStory(
  h: Harness,
  owner: Participant,
  steps: readonly ScriptedStep[] = submitting({}),
) {
  const { storyId, attemptId } = await begin(h, owner);
  assert.deepEqual(await h.runAttempt(attemptId, h.storyteller(steps)), {
    state: 'published',
    passage: 1,
  });
  return { storyId, attemptId };
}

async function choose(
  h: Harness,
  actor: Participant,
  storyId: string,
  passage: number,
  option = 0,
) {
  const count = h.started.length;
  admitted(
    await h.play.choose(actor, {
      storyId,
      passage,
      option,
      maximum: await h.maximumFor(actor, storyId),
    }),
  );
  return attemptStartedSince(h, count);
}

/** A workspace write of `passage.md` and of each extra file, then one submission. */
function proposalSteps(
  files: Readonly<Record<string, string>>,
  submit: Partial<Proposal>,
  passage = 'The lamp gutters.',
): ScriptedStep[] {
  const writes = Object.entries(files).map(([path, text]) =>
    call('write_file', { path, content: text }),
  );
  return [
    tools(
      call('write_file', { path: 'passage.md', content: passage }),
      ...writes,
    ),
    submission(submit),
  ];
}

function submission(submit: Partial<Proposal>): ScriptedStep {
  return tools(
    call('submit', {
      passage: { file: 'passage.md' },
      options: [{ label: 'Wait' }, { label: 'Go' }],
      publish: [],
      remove: [],
      atHand: [],
      ...submit,
    }),
  );
}

async function passageCount(
  h: Harness,
  actor: Participant,
  storyId: string,
): Promise<number> {
  return admitted(await h.play.listPassages(actor, storyId)).items.length;
}

async function libraryPaths(
  h: Harness,
  actor: Participant,
  storyId: string,
  passage: number,
) {
  return admitted(
    await h.play.readLibrary(actor, { storyId, passage }),
  ).items.map((entry) => entry.path);
}

describe('publication', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-61 an accepted proposal publishes its Markdown, title and options exactly', async () => {
    const owner = await h.participant();
    const text = '# Night\n\n*The lamp* gutters.\n\n- one\n- two \u{1F600}';
    const options = [
      { label: 'Wait', risk: 'the tide rises' },
      { label: 'Go' },
      { label: 'Call out' },
    ];
    const { storyId } = await openStory(
      h,
      owner,
      submitting({ text, title: 'Night', options }),
    );
    const passage = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.equal(passage.text, text);
    assert.equal(passage.title, 'Night');
    assert.deepEqual(passage.options, options);
  });

  it('SP-61 the title is optional and the passage may be given as text instead of a file', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner, [
      submission({ passage: { text: 'Inline text.' } }),
    ]);
    const passage = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.equal(passage.text, 'Inline text.');
    assert.equal(passage.title, undefined);
  });

  it('SP-62 a proposal that could not publish is returned for correction and seals nothing', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([
      tools(call('write_file', { path: 'passage.md', content: 'Corrected.' })),
      submission({ title: 'WRONG-ONE', options: [{ label: 'Only' }] }),
      submission({
        title: 'WRONG-TWO',
        publish: [{ file: 'missing.md', path: 'world/missing.md' }],
      }),
      submission({ title: 'Right' }),
    ]);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: 1,
    });
    assert.equal(
      storyteller.requests.length,
      4,
      'the Storyteller saw each refusal and sent a new proposal',
    );
    const passage = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.equal(passage.title, 'Right');
    assert.equal(passage.text, 'Corrected.');
    assert.equal(await passageCount(h, owner, storyId), 1);
    assert.deepEqual(await libraryPaths(h, owner, storyId, 1), []);
  });

  it('SP-62 SP-46 an attempt whose work limit ends after a refused submission fails as an invalid proposal, with nothing published', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const refused = submission({ options: [{ label: 'Only' }] });
    const storyteller = h.storyteller([
      tools(
        call('write_file', {
          path: 'passage.md',
          content: 'Never published.',
        }),
      ),
      ...Array.from(
        { length: h.policy.opening.scripted.steps + 2 },
        () => refused,
      ),
    ]);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'failed',
      reason: 'invalid_proposal',
    });
    assert.equal(
      admitted(await h.play.readStory(owner, storyId)).passage,
      null,
    );
    assert.equal(await passageCount(h, owner, storyId), 0);
  });

  it('SP-63 a new document is spoiler-sensitive unless classified ordinary, and a revised one keeps its class', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(
      h,
      owner,
      proposalSteps(
        { 'a.md': 'Secret.', 'b.md': 'Ordinary.' },
        {
          publish: [
            { file: 'a.md', path: 'world/a.md' },
            { file: 'b.md', path: 'world/b.md', spoiler: false },
          ],
        },
      ),
    );
    assert.deepEqual(await libraryPaths(h, owner, storyId, 1), ['world/b.md']);
    const attemptId = await choose(h, owner, storyId, 1);
    const revising = h.storyteller(
      proposalSteps(
        { 'a.md': 'Secret, revised.', 'b.md': 'Ordinary, revised.' },
        {
          publish: [
            { file: 'a.md', path: 'world/a.md', spoiler: false },
            { file: 'b.md', path: 'world/b.md' },
          ],
        },
        'Second.',
      ),
    );
    assert.equal((await h.runAttempt(attemptId, revising)).state, 'published');
    const library = admitted(
      await h.play.readLibrary(owner, { storyId, passage: 2 }),
    );
    assert.deepEqual(
      library.items.map((entry) => entry.path),
      ['world/b.md'],
    );
    const first = admitted(
      await h.play.readLibrary(owner, { storyId, passage: 1 }),
    );
    assert.notEqual(library.items[0]?.versionId, first.items[0]?.versionId);
  });

  it('SP-80 SP-171 a sealed proposal changes nothing the story has established until it publishes, and publishing only closes the operation as delivered', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Sealed.' }));
    assert.equal(
      (await h.runAttempt(attemptId, storyteller, { at: 'after_seal' })).state,
      'interrupted',
    );
    assert.equal(
      admitted(await h.play.readStory(owner, storyId)).passage,
      null,
    );
    assert.equal(await passageCount(h, owner, storyId), 0);
    const before = await h.operationOf(attemptId);
    assert.equal(
      before?.state,
      'open',
      'the operation stays open after the seal',
    );
    await h.recover({ executionEnded: true });
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 1)).text,
      'Sealed.',
    );
    assert.deepEqual(await h.operationOf(attemptId), {
      ...before,
      state: 'delivered',
    });
  });

  it('SP-80 SP-82 a sealed attempt whose financial clearance is pending does not publish, then publishes after it, without being regenerated', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Cleared later.' }));
    assert.equal(
      (await h.runAttempt(attemptId, storyteller, { at: 'after_seal' })).state,
      'interrupted',
    );
    const hold = await h.holdClearance(attemptId);
    await h.recover({ executionEnded: true });
    assert.equal(await passageCount(h, owner, storyId), 0);
    assert.equal(
      admitted(await h.play.readStory(owner, storyId)).passage,
      null,
    );
    await hold.release();
    await h.recover({ executionEnded: true });
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 1)).text,
      'Cleared later.',
    );
    assert.equal(storyteller.requests.length, 2, 'nothing was regenerated');
    assert.deepEqual(storyteller.sends, [1, 1]);
  });

  it('SP-81 SP-171 SP-175 a publication that fails before its commit leaves nothing, and its retry commits everything together', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(
      proposalSteps(
        { 'key.md': 'The brass key.' },
        {
          publish: [{ file: 'key.md', path: 'world/key.md', spoiler: false }],
          atHand: ['world/key.md'],
        },
      ),
    );
    assert.equal(
      (
        await h.runAttempt(attemptId, storyteller, {
          at: 'before_publish_commit',
        })
      ).state,
      'interrupted',
    );
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.equal(view.passage, null);
    assert.equal(await passageCount(h, owner, storyId), 0);
    assert.deepEqual(await h.play.readLibrary(owner, { storyId, passage: 1 }), {
      refused: 'not_found',
    });

    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: 1,
    });
    const after = admitted(await h.play.readStory(owner, storyId));
    assert.equal(after.passage?.number, 1);
    assert.equal(after.continuation, null);
    assert.deepEqual(await libraryPaths(h, owner, storyId, 1), [
      'world/key.md',
    ]);
    const next = h.storyteller(submitting({}));
    await h.runAttempt(await choose(h, owner, storyId, 1), next);
    assert.ok(
      [
        next.requests[0]?.system ?? '',
        ...(next.requests[0]?.messages.map((m) => m.content) ?? []),
      ]
        .join('\n')
        .includes('The brass key.'),
      'the document at hand was published with the passage',
    );
  });

  it('SP-82 SP-170 a step publishes at most once, and a repeated publication returns the existing passage', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await openStory(
      h,
      owner,
      submitting({ text: 'Only once.' }),
    );
    const again = h.storyteller(submitting({ text: 'Not this.' }));
    assert.deepEqual(await h.runAttempt(attemptId, again), {
      state: 'published',
      passage: 1,
    });
    await h.recover({ executionEnded: true });
    assert.equal(again.requests.length, 0);
    assert.equal(await passageCount(h, owner, storyId), 1);
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 1)).text,
      'Only once.',
    );
  });

  it('SP-83 passages are numbered from 1 in publication order, each one more than its base', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner, submitting({ text: 'One.' }));
    for (const [base, text] of [
      [1, 'Two.'],
      [2, 'Three.'],
    ] as const) {
      const end = await h.runAttempt(
        await choose(h, owner, storyId, base),
        h.storyteller(submitting({ text })),
      );
      assert.deepEqual(end, { state: 'published', passage: base + 1 });
    }
    const list = admitted(await h.play.listPassages(owner, storyId));
    assert.deepEqual(
      list.items.map((p) => p.number),
      [3, 2, 1],
    );
    assert.deepEqual(
      await Promise.all(
        [1, 2, 3].map(
          async (n) =>
            admitted(await h.play.readPassage(owner, storyId, n)).text,
        ),
      ),
      ['One.', 'Two.', 'Three.'],
    );
  });

  it('SP-84 a passage keeps the profile revision it was written under and its Library edition', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(
      h,
      owner,
      proposalSteps(
        { 'a.md': 'Ordinary.' },
        { publish: [{ file: 'a.md', path: 'world/a.md', spoiler: false }] },
      ),
    );
    const first = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.equal(first.profile.id, (await h.novelist()).id);
    assert.equal(typeof first.profile.revision, 'number');
    assert.equal('settings' in first, false);
    await h.runAttempt(
      await choose(h, owner, storyId, 1),
      h.storyteller(
        proposalSteps(
          { 'b.md': 'More.' },
          { publish: [{ file: 'b.md', path: 'world/b.md', spoiler: false }] },
          'Two.',
        ),
      ),
    );
    const second = admitted(await h.play.readPassage(owner, storyId, 2));
    assert.ok(
      second.edition > first.edition,
      'a publication with Library changes makes a new edition',
    );
    // Choosing from passage 1 adds the chosen option (SP-95); nothing it was published with changes.
    assert.deepEqual(admitted(await h.play.readPassage(owner, storyId, 1)), {
      ...first,
      chosen: 0,
    });
  });

  it('SP-85 SP-171 a participant who lost play capability is fenced out of publication, and restoring it does not revive the attempt', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const member = await h.addMember(storyId, owner, ['read', 'play']);
    const attemptId = await choose(h, member, storyId, 1);
    const storyteller = h.storyteller(submitting({ text: 'Fenced.' }));
    assert.equal(
      (await h.runAttempt(attemptId, storyteller, { at: 'after_seal' })).state,
      'interrupted',
    );
    await h.removeMember(storyId, owner, member);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'fenced',
    });
    assert.equal(await passageCount(h, owner, storyId), 1);
    await h.addMember(storyId, owner, ['read', 'play'], member);
    await h.recover({ executionEnded: true });
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'fenced',
    });
    assert.equal(await passageCount(h, owner, storyId), 1);
    assert.deepEqual(await h.play.readPassage(owner, storyId, 2), {
      refused: 'not_found',
    });
    const shown = admitted(await h.play.readStory(member, storyId));
    assert.ok(shown.continuation?.state === 'failed');
    assert.equal(shown.continuation.reason, 'cancelled');
    const retried = await h.play.retry(member, {
      storyId,
      attemptId: shown.continuation.retry.attemptId,
      maximum: shown.continuation.retry.maximum,
    });
    assert.ok(!isRefusal(retried));
    assert.notEqual(retried.attemptId, attemptId);
  });

  it('SP-170 concurrent choices of one passage admit one continuation, and a step is started once', async () => {
    const owner = await h.participant();
    const { storyId } = await openStory(h, owner);
    const count = h.started.length;
    const maximum = await h.maximumFor(owner, storyId);
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        h.play.choose(owner, { storyId, passage: 1, option: i % 2, maximum }),
      ),
    );
    const admittedSteps = new Set<string>();
    for (const result of results) {
      if (!isRefusal(result)) {
        admittedSteps.add(result.stepId);
      }
    }
    assert.equal(admittedSteps.size, 1);
    assert.ok(
      results.filter(isRefusal).every((r) => r.refused === 'already_chosen'),
    );
    assert.equal(h.started.length, count + 1);
    const chosen = admitted(await h.play.readPassage(owner, storyId, 1)).chosen;
    assert.ok(chosen === 0 || chosen === 1);
  });

  it('SP-175 duplicate deliveries and competing recovery passes converge on one publication', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Converged.' }));
    assert.equal(
      (await h.runAttempt(attemptId, storyteller, { at: 'after_seal' })).state,
      'interrupted',
    );
    await Promise.all([
      h.recover({ executionEnded: true }),
      h.recover({ executionEnded: true }),
    ]);
    const ends = await Promise.all([
      h.runAttempt(attemptId, storyteller),
      h.runAttempt(attemptId, storyteller),
    ]);
    assert.ok(ends.every((end) => end.state === 'published'));
    assert.equal(await passageCount(h, owner, storyId), 1);
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 1)).text,
      'Converged.',
    );
    assert.deepEqual(storyteller.sends, [1, 1]);
  });
});

/** Every word one model request carried: the instructions, the task and the tool results. */
function textOf(storyteller: ScriptedStoryteller, index: number): string {
  const request = storyteller.requests[index];
  assert.ok(request, `no request ${String(index)}`);
  return [request.system, ...request.messages.map((m) => m.content)].join('\n');
}

const SECRET = 'SPOILER-MARKER the keeper drowned the bell.';

/** A published story whose Library holds `world/a.md` and `world/secret.md`, both at hand. */
async function storyWithLibrary(h: Harness, owner: Participant) {
  const { storyId } = await openStory(
    h,
    owner,
    proposalSteps(
      { 'a.md': 'ORDINARY-MARKER the harbour.', 'secret.md': SECRET },
      {
        publish: [
          { file: 'a.md', path: 'world/a.md', spoiler: false },
          // The default classification: spoiler-sensitive (SP-63).
          { file: 'secret.md', path: 'world/secret.md' },
        ],
        atHand: ['world/a.md', 'world/secret.md'],
      },
    ),
  );
  return storyId;
}

describe("the Storyteller's own Library", () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-53 SP-96 a spoiler-sensitive document at hand reaches the next step with its text and stays hidden from the participant', async () => {
    const owner = await h.participant();
    const storyId = await storyWithLibrary(h, owner);
    const next = h.storyteller(submitting({}));
    await h.runAttempt(await choose(h, owner, storyId, 1), next);
    const first = textOf(next, 0);
    assert.ok(first.includes('ORDINARY-MARKER'));
    assert.ok(first.includes(SECRET), 'the spoiler-sensitive document at hand');
    assert.deepEqual(await libraryPaths(h, owner, storyId, 1), ['world/a.md']);
    // The harness database holds this one story so far.
    const [hidden] = await h.rows<{ document_id: string }>(
      `select c.document_id from story_document_class c
         join collection_document_version v
           on v.document_id = c.document_id and v.collection_id = c.library_id
        where v.path = 'world/secret.md' and c.class = 'spoiler_sensitive'`,
    );
    assert.ok(hidden);
    assert.deepEqual(
      await h.play.readLibraryDocument(owner, {
        storyId,
        passage: 1,
        documentId: hidden.document_id,
      }),
      { refused: 'not_found' },
    );
  });

  it('SP-54 SP-55 library_list, library_search and library_read give the Storyteller its spoiler-sensitive documents', async () => {
    const owner = await h.participant();
    const storyId = await storyWithLibrary(h, owner);
    const next = h.storyteller([
      tools(call('library_list', {})),
      tools(call('library_search', { query: 'drowned' })),
      tools(call('library_read', { path: 'world/secret.md' })),
      ...submitting({}),
    ]);
    await h.runAttempt(await choose(h, owner, storyId, 1), next);
    // Each request ends with the result of the call before it.
    const result = (index: number) =>
      next.requests[index]?.messages.at(-1)?.content ?? '';
    assert.match(result(1), /world\/secret\.md/);
    assert.match(result(2), /world\/secret\.md/);
    assert.ok(result(3).includes(SECRET));
  });
});

/** A proposal that could not publish, and what its refusal must name. */
const UNPUBLISHABLE: readonly [string, Partial<Proposal>, RegExp][] = [
  [
    'a leading slash',
    published('/characters/x.md'),
    /publish\.0\.path .*?: must not start or end with/,
  ],
  [
    'a colon',
    published('a:b.md'),
    /publish\.0\.path .*?: must not contain a control character/,
  ],
  [
    'a dot segment',
    published('a/../b.md'),
    /publish\.0\.path .*?: must not contain a \\?"\./,
  ],
  [
    'a path over 320 characters',
    published(`${'a'.repeat(150)}/${'b'.repeat(170)}`),
    /publish\.0\.path .*?: is too long/,
  ],
  [
    'a title over 200 characters',
    published(`${'t'.repeat(198)}.md`),
    /publish\.0\.path: [^"]*title/,
  ],
  [
    'an invalid removed path',
    { remove: ['/x.md'] },
    /remove\.0 .*?: must not start or end with/,
  ],
  [
    'an invalid at-hand path',
    { atHand: ['a\\b'] },
    /atHand\.0 .*?: must not contain a control character/,
  ],
  [
    'one path published twice',
    {
      publish: [
        { file: 'n.md', path: 'world/new.md', spoiler: false },
        { file: 'n.md', path: 'world/new.md', spoiler: false },
      ],
    },
    /publish\.1\.path: [^"]*twice/,
  ],
  [
    'one document removed twice',
    { remove: ['world/a.md', 'world/a.md'] },
    /remove\.1: [^"]*twice/,
  ],
  [
    'a path published and removed',
    { ...published('world/a.md'), remove: ['world/a.md'] },
    /remove\.0: [^"]*also published/,
  ],
  [
    'an unknown removal',
    { remove: ['none.md'] },
    /remove\.0: [^"]*no document/,
  ],
  [
    'an unknown document at hand',
    { atHand: ['none.md'] },
    /atHand\.0: [^"]*no document/,
  ],
  [
    'a removed document at hand',
    { remove: ['world/a.md'], atHand: ['world/a.md'] },
    /atHand\.0: [^"]*no document/,
  ],
  [
    'a path inside a document',
    published('world/a.md/child.md'),
    /world\/a\.md[^"]*folder/,
  ],
  [
    'an empty passage file',
    { passage: { file: 'empty.md' } },
    /passage: [^"]*empty/,
  ],
  [
    'a published file with a NUL',
    { publish: [{ file: 'nul.md', path: 'world/n.md', spoiler: false }] },
    /publish\.0\.file: [^"]*NUL[^"]*write the file again/,
  ],
  ['a NUL in the title', { title: 'Night\u0000' }, /title: [^"]*NUL/],
  [
    'a NUL in the passage text',
    { passage: { text: 'The tide\u0000 turns.' } },
    /passage\.text: [^"]*NUL/,
  ],
];

function published(path: string): Partial<Proposal> {
  return { publish: [{ file: 'n.md', path, spoiler: false }] };
}

describe('a proposal that could not publish', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  /** A continuation that submits `bad`, then a sound proposal; returns what it was told. */
  async function correcting(bad: Partial<Proposal>) {
    const owner = await h.participant();
    const storyId = await storyWithLibrary(h, owner);
    const storyteller = h.storyteller([
      tools(
        call('write_file', { path: 'passage.md', content: 'The tide turns.' }),
        call('write_file', { path: 'n.md', content: 'A note.' }),
        call('write_file', { path: 'empty.md', content: '' }),
        call('write_file', { path: 'nul.md', content: 'A\u0000note.' }),
      ),
      submission(bad),
      submission({}),
    ]);
    const end = await h.runAttempt(
      await choose(h, owner, storyId, 1),
      storyteller,
    );
    return { end, storyteller, owner, storyId };
  }

  for (const [name, bad, told] of UNPUBLISHABLE) {
    it(`SP-62 ${name} is refused, named and correctable`, async () => {
      const { end, storyteller } = await correcting(bad);
      assert.equal(storyteller.requests.length, 3, 'the refusal was answered');
      assert.match(textOf(storyteller, 2), told);
      assert.deepEqual(end, { state: 'published', passage: 2 });
    });
  }

  it('SP-62 the passage file is not published as a document, and the refusal is correctable', async () => {
    const { end, storyteller } = await correcting({
      passage: { file: 'passage.md' },
      publish: [{ file: 'passage.md', path: 'world/p.md', spoiler: false }],
    });
    assert.match(textOf(storyteller, 2), /passage is kept by itself/);
    assert.deepEqual(end, { state: 'published', passage: 2 });
  });

  it('SP-61 a workspace file named with a leading slash is that file, and publishes', async () => {
    const { end, owner, storyId } = await correcting({
      passage: { file: '/passage.md' },
      publish: [{ file: './n.md', path: 'world/n.md', spoiler: false }],
    });
    assert.deepEqual(end, { state: 'published', passage: 2 });
    assert.ok(
      (await libraryPaths(h, owner, storyId, 2)).includes('world/n.md'),
    );
  });
});

const CALL_BYTES = 256 * 1024;

/** A write of one document of `length` characters. */
const write = (path: string, length: number) =>
  call('write_file', { path, content: 'x'.repeat(length) });

describe("the size of the Storyteller's work", () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  async function run(
    steps: readonly ScriptedStep[],
    fault?: Parameters<Harness['runAttempt']>[2],
  ) {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(steps);
    let end = await h.runAttempt(attemptId, storyteller, fault);
    if (end.state === 'interrupted') {
      end = await h.runAttempt(attemptId, storyteller);
    }
    return { end, storyteller, owner, storyId };
  }

  it('SP-230 a step writes six documents of several KB in one go, and edits one', async () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f'];
    const { end, owner, storyId } = await run([
      tools(...names.map((n) => write(`${n}.md`, 8000))),
      tools(call('read_file', { path: 'a.md' })),
      tools(
        call('edit_file', {
          path: 'a.md',
          old_string: 'x'.repeat(8000),
          new_string: 'y'.repeat(9000),
        }),
      ),
      submission({
        passage: { text: 'The lamp gutters.' },
        publish: names.map((n) => ({
          file: `${n}.md`,
          path: `world/${n}.md`,
          spoiler: false,
        })),
      }),
    ]);
    assert.deepEqual(end, { state: 'published', passage: 1 });
    assert.equal((await libraryPaths(h, owner, storyId, 1)).length, 6);
  });

  it('SP-230 a write over the bound is refused, names the bound, and can be corrected', async () => {
    const { end, storyteller } = await run([
      tools(write('big.md', CALL_BYTES)),
      ...submitting({}),
    ]);
    assert.match(textOf(storyteller, 1), /input-too-large[^}]*262144/);
    assert.deepEqual(end, { state: 'published', passage: 1 });
  });

  it('SP-230 the Storyteller is told how many calls a step may propose', async () => {
    const { storyteller } = await run(submitting({}));
    assert.match(textOf(storyteller, 0), /"callsPerStep":16/);
  });

  it('SP-61 a reply that writes three files and submits publishes on that reply', async () => {
    const names = ['a', 'b', 'c'];
    const { end, storyteller, owner, storyId } = await run([
      tools(
        ...names.map((n) => write(`${n}.md`, 100)),
        ...submitting({
          publish: names.map((n) => ({
            file: `${n}.md`,
            path: `world/${n}.md`,
            spoiler: false,
          })),
        }).flatMap((step) => (step.kind === 'tools' ? step.calls : [])),
      ),
    ]);
    assert.deepEqual(end, { state: 'published', passage: 1 });
    assert.equal(storyteller.requests.length, 1);
    assert.equal((await libraryPaths(h, owner, storyId, 1)).length, 3);
  });

  it('SP-231 documents at hand that the next step could not carry are refused and correctable', async () => {
    const atHand = ['world/a.md', 'world/b.md'];
    const publish = [
      { file: 'a.md', path: 'world/a.md', spoiler: false },
      { file: 'b.md', path: 'world/b.md', spoiler: false },
    ];
    const { end, storyteller, owner, storyId } = await run([
      tools(write('a.md', 50_000), write('b.md', 50_000)),
      submission({ passage: { text: 'Fog.' }, publish, atHand }),
      submission({
        passage: { text: 'Fog.' },
        publish,
        atHand: ['world/a.md'],
      }),
    ]);
    assert.match(textOf(storyteller, 2), /atHand: [^"]*98304/);
    assert.deepEqual(end, { state: 'published', passage: 1 });
    const next = h.storyteller(submitting({}));
    assert.deepEqual(
      await h.runAttempt(await choose(h, owner, storyId, 1), next),
      { state: 'published', passage: 2 },
    );
  });

  it('SP-57 a replayed turn is given the same refusal, with its named problems', async () => {
    const { end, storyteller } = await run(
      [
        tools(call('write_file', { path: 'n.md', content: 'A note.' })),
        submission({
          passage: { text: 'Fog.' },
          publish: [{ file: 'n.md', path: '/n.md', spoiler: false }],
        }),
        submission({ passage: { text: 'Fog.' } }),
      ],
      { at: 'before_send', call: 3 },
    );
    assert.match(
      textOf(storyteller, 2),
      /publish\.0\.path .*?: must not start or end with/,
    );
    assert.deepEqual(end, { state: 'published', passage: 1 });
  });
});

describe('the turn rules and what a step can read', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  async function run(
    steps: readonly ScriptedStep[],
    owner?: Participant,
    attempt?: string,
  ) {
    const who = owner ?? (await h.participant());
    const begun = attempt === undefined ? await begin(h, who) : undefined;
    const storyteller = h.storyteller(steps);
    const end = await h.runAttempt(
      attempt ?? begun?.attemptId ?? '',
      storyteller,
    );
    return { end, storyteller, owner: who, storyId: begun?.storyId ?? '' };
  }

  it('SP-230 a reply with more calls than a step takes runs none, says the limit and the turn goes on', async () => {
    const many = Array.from({ length: 17 }, (_, i) =>
      write(`${String(i)}.md`, 10),
    );
    const { end, storyteller } = await run([tools(...many), ...submitting({})]);
    assert.match(textOf(storyteller, 1), /too-many-calls.*at most 16 /);
    assert.deepEqual(end, { state: 'published', passage: 1 });
  });

  it('SP-230 a reply without a tool call is reminded and the preparation goes on', async () => {
    const { end, storyteller, owner, storyId } = await run([
      tools(),
      tools(write('a.md', 100)),
      submission({
        passage: { text: 'Fog.' },
        publish: [{ file: 'a.md', path: 'a.md', spoiler: false }],
      }),
    ]);
    assert.match(textOf(storyteller, 1), /must call a tool/);
    assert.deepEqual(end, { state: 'published', passage: 1 });
    assert.equal((await libraryPaths(h, owner, storyId, 1)).length, 1);
  });

  it('SP-62 every problem is named in one refusal, in words', async () => {
    const { storyteller } = await run([
      submission({
        passage: { text: 'Fog.' },
        options: [{ label: 'Wait.' }],
        publish: [{ file: 'none.md', path: '/x.md', spoiler: false }],
        remove: ['gone.md'],
      }),
      ...submitting({}),
    ]);
    const refusal = textOf(storyteller, 1);
    assert.match(refusal, /options: /);
    assert.match(refusal, /none\.md: the workspace has no such file/);
    assert.match(refusal, /publish\.0\.path .*?: must not start or end with/);
    assert.match(refusal, /remove\.0: there is no document at gone\.md/);
  });

  it('SP-231 SP-232 a passage too large for the next step is refused, and a long one is read in pages', async () => {
    const long = 'p'.repeat(25_000);
    const first = await run([
      submission({ passage: { text: 'x'.repeat(98_304) } }),
      tools(write('a.md', 25_000)),
      submission({
        passage: { text: long },
        publish: [{ file: 'a.md', path: 'a.md', spoiler: false }],
      }),
    ]);
    assert.match(textOf(first.storyteller, 1), /passage: [^"]*98304/);
    assert.deepEqual(first.end, { state: 'published', passage: 1 });
    const next = await run(
      [
        tools(call('passage_read', { number: 1 })),
        tools(call('library_read', { path: 'a.md', offset: 20_000 })),
        ...submitting({}),
      ],
      first.owner,
      await choose(h, first.owner, first.storyId, 1),
    );
    assert.deepEqual(next.end, { state: 'published', passage: 2 });
    const result = (index: number) =>
      next.storyteller.requests[index]?.messages.at(-1)?.content ?? '';
    assert.match(result(1), /"next":10000/);
    assert.match(result(2), /x{5000}/);
    assert.doesNotMatch(result(2), /"next"|x{5001}/);
  });

  it('SP-231 a submission accepted at the next input bound starts its next step', async () => {
    const options = [
      { label: 'é'.repeat(100), risk: 'é'.repeat(300) },
      { label: 'a'.repeat(120), risk: 'a'.repeat(500) },
    ];
    const sized = (length: number) =>
      submission({ passage: { text: 'x'.repeat(length) }, options });
    const probe = await run([sized(98_304), ...submitting({})]);
    const named = /would be given (\d+) bytes/.exec(
      textOf(probe.storyteller, 1),
    );
    const fits = 98_304 - (Number(named?.[1]) - 98_304);
    const first = await run([sized(fits + 1), sized(fits)]);
    assert.match(textOf(first.storyteller, 1), /would be given 98305 bytes/);
    assert.deepEqual(first.end, { state: 'published', passage: 1 });
    const next = await run(
      submitting({}),
      first.owner,
      await choose(h, first.owner, first.storyId, 1),
    );
    assert.deepEqual(next.end, { state: 'published', passage: 2 });
  });
});

describe('documents already in the Library are not published again', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  async function second(steps: readonly ScriptedStep[]) {
    const owner = await h.participant();
    const storyId = await storyWithLibrary(h, owner);
    const storyteller = h.storyteller(steps);
    const end = await h.runAttempt(
      await choose(h, owner, storyId, 1),
      storyteller,
    );
    return { end, storyteller, owner, storyId };
  }
  const copy = (file: string, path: string) =>
    submission({
      passage: { text: 'Fog.' },
      publish: [{ file, path, spoiler: false }],
    });

  const unchanged = () =>
    call('write_file', {
      path: 'c.md',
      content: 'ORDINARY-MARKER the harbour.',
    });

  it('SP-62 an identical copy is refused at another path, naming the document', async () => {
    const { end, storyteller } = await second([
      tools(unchanged()),
      copy('c.md', 'other/copy.md'),
      submission({ passage: { text: 'Fog.' } }),
    ]);
    assert.match(
      textOf(storyteller, 2),
      /identical to the Library document world\/a\.md/,
    );
    assert.deepEqual(end, { state: 'published', passage: 2 });
  });

  it('SP-62 an unchanged document published at its own path publishes on that reply', async () => {
    const { end, storyteller } = await second([
      tools(unchanged()),
      copy('c.md', 'world/a.md'),
    ]);
    assert.deepEqual(end, { state: 'published', passage: 2 });
    assert.equal(storyteller.requests.length, 2);
  });

  it('AGT-64 SP-57 a failed edit keeps the submission of its reply from publishing and replays as refused', async () => {
    const { end, storyteller, storyId } = await second([
      tools(unchanged()),
      tools(
        call('read_file', { path: 'c.md' }),
        call('edit_file', {
          path: 'c.md',
          old_string: 'no such words',
          new_string: 'other words',
        }),
        ...submitting({ text: 'Unedited.' }).flatMap((step) =>
          step.kind === 'tools' ? step.calls : [],
        ),
      ),
      submission({ passage: { text: 'Fog.' } }),
    ]);
    assert.match(textOf(storyteller, 2), /submission-not-run/);
    assert.match(textOf(storyteller, 2), /not-applied/);
    assert.deepEqual(end, { state: 'published', passage: 2 });
    const [edit] = await h.db
      .select()
      .from(storyToolCall)
      .where(
        and(
          eq(storyToolCall.storyId, storyId),
          eq(storyToolCall.tool, 'edit_file'),
        ),
      );
    assert.ok(edit !== undefined);
    assert.equal(edit.state, 'not_invoked');
    const replayed = await answerOf(h.db, storyId, edit);
    assert.equal(replayed.kind, 'recoverable');
  });

  it('SP-46 a work limit after submissions that were not run is reported as work_limit', async () => {
    const owner = await h.participant();
    const { attemptId } = await begin(h, owner);
    const refused = submission({ options: [{ label: 'Only' }] });
    const both = tools(call('submit', {}), call('submit', {}));
    const end = await h.runAttempt(
      attemptId,
      h.storyteller([
        refused,
        ...Array.from(
          { length: h.policy.opening.scripted.steps + 2 },
          () => both,
        ),
      ]),
    );
    assert.deepEqual(end, { state: 'failed', reason: 'work_limit' });
  });

  it('SP-62 a missing file for a Library document says the document is already there', async () => {
    const { storyteller } = await second([
      copy('world/a.md', 'world/a.md'),
      submission({ passage: { text: 'Fog.' } }),
    ]);
    assert.match(
      textOf(storyteller, 1),
      /world\/a\.md: the workspace has no such file; the Library already holds world\/a\.md/,
    );
  });

  it('SP-62 a document may be moved', async () => {
    const { end } = await second([
      tools(
        call('write_file', {
          path: 'c.md',
          content: 'ORDINARY-MARKER the harbour.',
        }),
      ),
      submission({
        passage: { text: 'Fog.' },
        publish: [{ file: 'c.md', path: 'other/a.md', spoiler: false }],
        remove: ['world/a.md'],
        atHand: [],
      }),
    ]);
    assert.deepEqual(end, { state: 'published', passage: 2 });
  });
});
