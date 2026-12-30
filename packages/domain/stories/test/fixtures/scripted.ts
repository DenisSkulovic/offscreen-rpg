// The stored facts the specs script a database with. No cases here.
import { createHash } from 'node:crypto';
import {
  storedRow,
  storedRows,
  type ExpectedStatement,
  type Statement,
} from '@offscreen/db/testing';
import {
  storytellerProfile,
  storytellerProfileRevision,
} from '@offscreen/storyteller/db';
import {
  story,
  storyConfiguration,
  storyConfigurationReference,
  storyMember,
  storyReceipt,
} from '../../src/db/stories.table.js';
import { canonicalJson } from '../../src/receipts/identity.rules.js';

export const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const storyId = id(1);
export const alice = { userId: 'alice' };

/** Each statement as its verb, table and row lock, to state the order of effects. */
export const steps = (statements: readonly Statement[]) =>
  statements.map(({ text }) => {
    const plain = text.trim().replace(/\s+/g, ' ');
    const verb = plain.split(' ')[0]?.toLowerCase() ?? '';
    const table = /\b(?:from|into|update) "?(\w+)"?/i.exec(plain)?.[1];
    const lock = / for (no key update|key share|update|share)$/i.exec(
      plain,
    )?.[1];
    return [verb, table, lock && `for ${lock}`].filter(Boolean).join(' ');
  });

export type Capabilities = readonly [
  admin: boolean,
  read: boolean,
  play: boolean,
];

/** The story root at `revision`, or no story. */
export const root = (revision?: number): ExpectedStatement => ({
  statement: 'from "story" where',
  values: [storyId],
  answer: storedRows(
    revision === undefined
      ? []
      : [
          storedRow(story, {
            id: storyId,
            managed_collection_id: id(2),
            current_configuration_revision: revision,
          }),
        ],
  ),
});

/** One member's row, or none. */
export const member = (
  userId: string,
  can?: Capabilities,
  memberId = id(3),
): ExpectedStatement => ({
  statement: /"can_play" from "story_member"/,
  values: [storyId, userId],
  answer: storedRows(
    can === undefined
      ? []
      : [
          storedRow(storyMember, {
            id: memberId,
            user_id: userId,
            can_admin: can[0],
            can_read: can[1],
            can_play: can[2],
          }),
        ],
  ),
});
export const administrator = member('alice', [true, true, true]);

/** No receipt under alice's key `k` for `action`. */
export const unused = (action: string): ExpectedStatement => ({
  statement: 'from "story_receipt"',
  values: ['alice', action, 'k'],
});

/**
 * The fingerprint of a request of alice, computed beside the code under test: SHA-256 of its canonical
 * text, in `version` 2 as every release since has recorded it.
 */
export const digestOf = (action: string, input: object, version = 2) =>
  createHash('sha256')
    .update(canonicalJson({ v: version, action, actor: 'alice', input }))
    .digest('hex');

/** A receipt under alice's key `k`, of a result at revision 2 of the story. */
export const receipt = (
  action: string,
  digest: string,
  result: { story_id?: string | null; revision?: number | null } = {},
): ExpectedStatement => ({
  statement: 'from "story_receipt"',
  values: ['alice', action, 'k'],
  answer: storedRows([
    storedRow(storyReceipt, {
      digest,
      story_id: result.story_id === undefined ? storyId : result.story_id,
      result_configuration_revision:
        result.revision === undefined ? 2 : result.revision,
    }),
  ]),
});

export const save = {
  storyId,
  expectedRevision: 1,
  key: 'k',
  direction: 'Begin.',
  references: [],
};
export const creation = {
  profile: 'default',
  direction: 'Begin.',
  references: [],
};

export const chosen = { profileId: id(7), revisionId: id(8) };
/** The chosen profile's root as the selection locks it, or no profile. */
export const profileRoot = (
  kind?: 'builtin' | 'custom',
): ExpectedStatement => ({
  statement: 'from "storyteller_profile" where',
  values: [chosen.profileId],
  answer: storedRows(
    kind === undefined
      ? []
      : [
          storedRow(storytellerProfile, {
            id: chosen.profileId,
            kind,
            is_public: true,
            is_archived: false,
          }),
        ],
  ),
});
export const noRole: ExpectedStatement = {
  statement: 'from "storyteller_profile_member"',
  values: [chosen.profileId, 'alice'],
};
/** A built-in profile that has the chosen revision. */
export const selectable: ExpectedStatement[] = [
  profileRoot('builtin'),
  noRole,
  {
    statement: 'from "storyteller_profile_revision"',
    values: [chosen.profileId, chosen.revisionId],
    answer: storedRows([
      storedRow(storytellerProfileRevision, { id: chosen.revisionId }),
    ]),
  },
];
export const noCollection = (collectionId: string): ExpectedStatement => ({
  statement: 'from "document_collection"',
  values: [collectionId],
});

export const carried = { collectionId: id(9), edition: 3 };
/** The current revision's profile columns, whose prompt was edited. */
export const currentProfile = (
  profileId = id(4),
  revisionId = id(5),
): ExpectedStatement => ({
  statement: 'from "story_configuration" where',
  values: [storyId, 1],
  answer: storedRows([
    storedRow(storyConfiguration, {
      profile_id: profileId,
      profile_revision_id: revisionId,
      storyteller_prompt: 'Like a pirate.',
    }),
  ]),
});
/** What a save by an administrator reads of the current revision. */
export const current: ExpectedStatement[] = [
  root(1),
  administrator,
  unused('save-configuration'),
  currentProfile(),
];
export const carriedReference: ExpectedStatement = {
  statement: 'from "story_configuration_reference"',
  values: [storyId, 1],
  answer: storedRows([
    storedRow(storyConfigurationReference, {
      collection_id: carried.collectionId,
      edition: carried.edition,
      alias: 'the-bell',
    }),
  ]),
};

/** A creation under an unused key, up to its owner member. */
export const beginning: ExpectedStatement[] = [
  unused('create-story'),
  { statement: 'insert into "document_collection"', answer: [{ id: id(6) }] },
  { statement: 'insert into "collection_edition"', values: ['Untitled story'] },
  { statement: 'insert into "story"', values: ['Begin.', 'active'] },
  { statement: 'insert into "story_member"', values: ['alice', true] },
];
/** The current default profile, or none. */
export const defaultHead = (exists: boolean): ExpectedStatement => ({
  statement: 'from "storyteller_profile" inner join',
  answer: exists
    ? [
        {
          profileId: chosen.profileId,
          kind: 'builtin',
          builtinKey: 'novelist',
          isArchived: false,
          headRevisionId: chosen.revisionId,
          name: 'Novelist',
          description: '',
          body: 'Write.',
          bodySha256: createHash('sha256').update('Write.').digest('hex'),
          presentation: {},
        },
      ]
    : [],
});
/** One collection the actor may read, adopted at its current edition. */
export const adoptable = (
  collectionId: string,
  edition: number,
  title: string,
): ExpectedStatement[] => [
  {
    statement: 'from "document_collection"',
    values: [collectionId],
    answer: [
      {
        id: collectionId,
        mode: 'ordinary',
        retiredAt: null,
        managerScopeId: null,
      },
    ],
  },
  {
    statement: 'from "collection_grant"',
    values: [collectionId, 'alice'],
    answer: [{ role: 'reader' }],
  },
  {
    statement: 'from "collection_edition"',
    values: [collectionId],
    answer: [{ edition, title }],
  },
  {
    statement: 'FROM collection_document_version',
    values: [collectionId, edition],
  },
  {
    statement: 'insert into "collection_indexed_edition"',
    values: [collectionId, edition],
  },
  {
    statement: 'insert into "collection_adoption"',
    values: [collectionId, edition],
  },
];
