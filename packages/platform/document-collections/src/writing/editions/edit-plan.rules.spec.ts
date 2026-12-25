import { expect, test } from 'vitest';
import type { PreparedBody } from '../../texts/body.rules.js';
import {
  findPathCollision,
  isNoOpEdit,
  joinPlans,
  notRemovedConflict,
  planCreate,
  planCurrent,
  planRestore,
  requireBodyTextId,
  toCommittedResult,
} from './edit-plan.rules.js';
import type { EditPlan, OpenVersion } from './edit.types.js';

const current: OpenVersion = {
  documentId: 'd1',
  versionId: 'v1',
  path: 'a.md',
  title: 'A',
  mediaType: 'text/markdown',
  labels: ['x'],
  bodyTextId: 't1',
  bodyDigest: 'digest of body',
};
const { versionId: _, ...retained } = current;
const update = {
  kind: 'update',
  documentId: 'd1',
  expectedVersionId: 'v1',
} as const;
const restore = { kind: 'restore', documentId: 'd1' } as const;

function makeBody(text: string): PreparedBody {
  return { text, sha256: `digest of ${text}`, utf8Bytes: text.length };
}

function makePlan(changes: Partial<EditPlan> = {}): EditPlan {
  return { closes: [], opens: [], creates: [], bodies: [], ...changes };
}

test('DC-20 DC-24 a new document opens a version under its id and stores its body', () => {
  const plan = planCreate(
    {
      kind: 'create',
      path: 'n.md',
      title: 'N',
      mediaType: 'text/plain',
      labels: ['l'],
      body: makeBody('new'),
    },
    'd9',
  );

  expect(plan).toStrictEqual({
    closes: [],
    creates: ['d9'],
    opens: [
      {
        documentId: 'd9',
        path: 'n.md',
        title: 'N',
        mediaType: 'text/plain',
        labels: ['l'],
        bodyDigest: 'digest of new',
      },
    ],
    bodies: [{ body: makeBody('new') }],
  });
});

test.each([
  { kind: 'update', name: 'has no open version', open: undefined },
  { kind: 'remove', name: 'has no open version', open: undefined },
  {
    kind: 'update',
    name: 'has another open version',
    open: { ...current, versionId: 'v2' },
  },
  {
    kind: 'remove',
    name: 'has another open version',
    open: { ...current, versionId: 'v2' },
  },
] as const)(
  'DC-21 DC-68 the change $kind of a document that $name conflicts',
  ({ kind, open }) => {
    expect(planCurrent({ ...update, kind }, open)).toStrictEqual({
      kind: 'conflict',
      reason: 'version',
      documentId: 'd1',
    });
  },
);

test('DC-28 DC-69 an update that changes nothing closes and opens nothing', () => {
  const same = {
    ...update,
    path: 'a.md',
    title: 'A',
    mediaType: 'text/markdown',
    labels: ['x'],
    body: makeBody('body'),
  };

  expect(planCurrent(same, current)).toStrictEqual({
    kind: 'planned',
    plan: makePlan(),
  });
});

test.each([
  { name: 'path', change: { path: 'b.md' } },
  { name: 'title', change: { title: 'B' } },
  { name: 'media type', change: { mediaType: 'text/plain' } },
  { name: 'label', change: { labels: ['y'] } },
  { name: 'empty list of labels', change: { labels: [] } },
  { name: 'further label', change: { labels: ['x', 'y'] } },
])(
  'DC-24 DC-67 DC-69 another $name closes the version and opens one with the stored body',
  ({ change }) => {
    expect(planCurrent({ ...update, ...change }, current)).toStrictEqual({
      kind: 'planned',
      plan: makePlan({
        closes: [current],
        opens: [{ ...retained, ...change }],
      }),
    });
  },
);

test('DC-24 DC-67 another body is stored as a difference from the one it replaces', () => {
  const planned = planCurrent({ ...update, body: makeBody('next') }, current);

  expect(planned).toMatchObject({
    kind: 'planned',
    plan: {
      closes: [current],
      opens: [{ documentId: 'd1', bodyDigest: 'digest of next' }],
      bodies: [{ body: makeBody('next'), baseTextId: 't1' }],
    },
  });
});

test('DC-25 a removal closes the open version and opens nothing', () => {
  expect(planCurrent({ ...update, kind: 'remove' }, current)).toStrictEqual({
    kind: 'planned',
    plan: makePlan({ closes: [current] }),
  });
});

test.each([
  { name: 'at its old path', change: restore, path: 'a.md' },
  {
    name: 'at the path named',
    change: { ...restore, path: 'z.md' },
    path: 'z.md',
  },
])('DC-26 a restore opens the retained version $name', ({ change, path }) => {
  expect(planRestore(change, retained)).toStrictEqual({
    kind: 'planned',
    plan: makePlan({ opens: [{ ...retained, path }] }),
  });
});

test('DC-131 a restore of an unknown version conflicts', () => {
  expect(planRestore(restore, undefined)).toStrictEqual({
    kind: 'conflict',
    reason: 'version',
    documentId: 'd1',
  });
});

test('DC-131 a restore of a document that is not removed conflicts', () => {
  expect(notRemovedConflict('d1')).toStrictEqual({
    kind: 'conflict',
    reason: 'not_removed',
    documentId: 'd1',
  });
});

test('DC-20 the plan of a batch holds the plans of its changes in their order', () => {
  const body = { body: makeBody('new') };

  const plan = joinPlans([
    makePlan({ closes: [current] }),
    makePlan({ creates: ['d2'], bodies: [body] }),
    makePlan({ opens: [retained], creates: ['d3'] }),
  ]);

  expect(plan).toStrictEqual({
    closes: [current],
    opens: [retained],
    creates: ['d2', 'd3'],
    bodies: [body],
  });
});

test.each([
  {
    name: 'a change that touches nothing',
    changes: 1,
    plan: makePlan(),
    titleChanged: false,
    noOp: true,
  },
  {
    name: 'another title',
    changes: 1,
    plan: makePlan(),
    titleChanged: true,
    noOp: false,
  },
  {
    name: 'no change, which is a checkpoint,',
    changes: 0,
    plan: makePlan(),
    titleChanged: false,
    noOp: false,
  },
  {
    name: 'a version that closes',
    changes: 1,
    plan: makePlan({ closes: [current] }),
    titleChanged: false,
    noOp: false,
  },
  {
    name: 'a version that opens',
    changes: 1,
    plan: makePlan({ opens: [retained] }),
    titleChanged: false,
    noOp: false,
  },
])(
  'DC-28 DC-108 whether a batch with $name is without effect is $noOp',
  ({ changes, plan, titleChanged, noOp }) => {
    expect(isNoOpEdit(changes, plan, titleChanged)).toBe(noOp);
  },
);

test('DC-18 a path that another open document keeps collides', () => {
  const open = new Map([['d1', current]]);
  const plan = makePlan({ opens: [{ ...retained, documentId: 'd2' }] });

  expect(findPathCollision(open, plan)).toStrictEqual({
    path: 'a.md',
    kind: 'duplicate',
    other: 'a.md',
  });
});

test('DC-18 a path whose document leaves it in the same batch is free', () => {
  const open = new Map([['d1', current]]);
  const plan = makePlan({
    closes: [current],
    opens: [{ ...retained, documentId: 'd2' }],
  });

  expect(findPathCollision(open, plan)).toBe(undefined);
});

test('DC-67 a version whose body was stored names its text', () => {
  expect(requireBodyTextId({ bodyTextId: 't1' })).toBe('t1');
});

test('DC-67 a version whose body was not stored is not written', () => {
  expect(() => requireBodyTextId({ bodyTextId: undefined })).toThrow(
    'Version body was not stored',
  );
});

test('DC-20 a result names as removed only the documents that were not opened again', () => {
  const changed = [{ documentId: 'd1', versionId: 'v3', path: 'a.md' }];
  const ended = [{ documentId: 'd1' }, { documentId: 'd2' }];

  const result = toCommittedResult(
    { edition: 2, replayed: false },
    changed,
    ended,
  );

  expect(result).toStrictEqual({
    kind: 'committed',
    edition: 2,
    replayed: false,
    changed,
    removed: ['d2'],
  });
});
