import { z } from 'zod';
import { playerPhaseSchema } from './progress.js';

/*
 * Development inspection DTOs (DWB §3), separate from the player DTOs. Metadata only: no
 * body, content digest or served-revision identity. The value lists mirror the table checks
 * (a unit test holds them equal), because this module cannot import `db`.
 */

export const INSPECTION_EVENTS_MAX = 100;
export const INSPECTION_PAGE_BYTES = 256 * 1024;
export const WORKBENCH_ATTEMPTS_MAX = 100;

export const inspectionCoverageSchema = z.enum([
  'not recorded',
  'truncated',
  'erased',
  'corrupt',
  'busy',
  'not applicable',
]);
export type InspectionCoverage = z.infer<typeof inspectionCoverageSchema>;

export const inspectionPurposeSchema = z.enum([
  'initialization',
  'opening',
  'continuation',
  'prepared-opening',
]);
export const inspectionAttemptStatusSchema = z.enum([
  'running',
  'sealed',
  'published',
  'failed_known',
  'held',
]);
export const inspectionStepStatusSchema = z.enum([
  'reserved',
  'dispatched',
  'answer',
  'proposals',
  'refused',
  'failed',
  'unknown',
  'cancelled',
]);
export const inspectionEffectStatusSchema = z.enum([
  'reserved',
  'not_invoked',
  'invoked',
  'ok',
  'recoverable',
  'denied',
  'failed',
  'unknown',
  'cancelled',
]);

/** `?attempt=` of the workbench manifest. */
export const workbenchQuerySchema = z.strictObject({
  attempt: z.uuid().optional(),
});
export type WorkbenchQuery = z.infer<typeof workbenchQuerySchema>;

/** `?after=` of an attempt's events; the cursor is opaque. */
export const attemptEventsQuerySchema = z.strictObject({
  after: z.string().min(1).max(512).optional(),
});
export type AttemptEventsQuery = z.infer<typeof attemptEventsQuerySchema>;

/** One selector entry. An admission without an attempt (authored opening) has nulls. */
export const workbenchAttemptSchema = z.strictObject({
  admissionId: z.uuid(),
  purpose: inspectionPurposeSchema,
  attemptId: z.uuid().nullable(),
  attemptOrdinal: z.int().min(1).nullable(),
  status: inspectionAttemptStatusSchema.nullable(),
  /** Set only on the entry that produced the publication. */
  publicationSequence: z.int().min(1).nullable(),
});
export type WorkbenchAttempt = z.infer<typeof workbenchAttemptSchema>;

const sectionSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('available'), count: z.int().min(1) }),
  // No zero count: a missing row is not recorded, never "no work".
  z.strictObject({
    state: z.literal('unavailable'),
    coverage: inspectionCoverageSchema,
  }),
]);
export type WorkbenchSection = z.infer<typeof sectionSchema>;

const PG_INT_MAX = 2147483647;
export const WORKBENCH_SKILLS_MAX = 100;
export const WORKBENCH_REFERENCES_MAX = 4;
const positiveInt = z.int().min(1).max(PG_INT_MAX);
const nonNegativeInt = z.int().min(0).max(PG_INT_MAX);

/**
 * What the admission was configured with. This is configuration, not proof of the model's
 * actual input or of any tool use.
 */
export const workbenchContextSchema = z.discriminatedUnion('state', [
  z.strictObject({
    state: z.literal('available'),
    configurationRevision: positiveInt,
    baseSequence: nonNegativeInt,
    /** Zero-based; null when the admission did not choose an option. */
    chosenOptionOrdinal: nonNegativeInt.nullable(),
    profile: z.strictObject({
      profileId: z.uuid(),
      revisionId: z.uuid(),
      revision: positiveInt,
      // PostgreSQL counts code points, not UTF-16 units.
      name: z.string().refine((n) => ((len: number) => len >= 1 && len <= 120)(Array.from(n).length)),
    }),
    skills: z
      .array(
        z.strictObject({
          skillVersionId: z.uuid(),
          name: z.string().min(1).max(64),
          version: positiveInt,
        }),
      )
      .max(WORKBENCH_SKILLS_MAX),
    skillsTruncated: z.boolean(),
    references: z
      .array(
        z.strictObject({
          alias: z.string().regex(/^[a-z0-9-]{1,48}$/),
          collectionId: z.uuid(),
          edition: nonNegativeInt,
        }),
      )
      .max(WORKBENCH_REFERENCES_MAX),
  }),
  z.strictObject({
    state: z.literal('unavailable'),
    coverage: inspectionCoverageSchema,
  }),
]);
export type WorkbenchContext = z.infer<typeof workbenchContextSchema>;

export const workbenchSchema = z.strictObject({
  storyId: z.uuid(),
  phase: playerPhaseSchema,
  /** Changes whenever the selected attempt's visible facts change. */
  revision: z.string(),
  /** Position after the rows counted here; `null` without an attempt. */
  cursor: z.string().nullable(),
  selected: workbenchAttemptSchema
    .extend({
      /** The publication this attempt made, for the committed-changes read. */
      publicationId: z.uuid().nullable(),
      startState: z.string().nullable(),
      heldReason: z.string().nullable(),
      failureCode: z.string().nullable(),
    })
    .nullable(),
  /** Newest first. */
  attempts: z.array(workbenchAttemptSchema).max(WORKBENCH_ATTEMPTS_MAX),
  /** Older entries exist beyond `attempts`. */
  attemptsTruncated: z.boolean(),
  sections: z.strictObject({ steps: sectionSchema, effects: sectionSchema }),
  /** The selected admission's pinned configuration. */
  context: workbenchContextSchema,
});
export type Workbench = z.infer<typeof workbenchSchema>;

export const inspectionStepSchema = z.strictObject({
  ordinal: z.int().min(1),
  stepId: z.string(),
  logicalAttemptId: z.string(),
  turnId: z.string(),
  parentEffectKey: z.string().nullable(),
  status: inspectionStepStatusSchema,
  reason: z.string().nullable(),
  createdAt: z.string(),
  dispatchedAt: z.string().nullable(),
  terminalAt: z.string().nullable(),
});
export type InspectionStep = z.infer<typeof inspectionStepSchema>;

export const inspectionEffectSchema = z.strictObject({
  ordinal: z.int().min(1),
  effectKey: z.string(),
  toolName: z.string(),
  toolVersion: z.string(),
  status: inspectionEffectStatusSchema,
  receiptRef: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type InspectionEffect = z.infer<typeof inspectionEffectSchema>;

/**
 * Steps and effects are numbered separately, so each list is ordered on its own and no
 * order between a step and an effect is claimed.
 */
export const attemptEventsPageSchema = z.strictObject({
  steps: z.array(inspectionStepSchema).max(INSPECTION_EVENTS_MAX),
  effects: z.array(inspectionEffectSchema).max(INSPECTION_EVENTS_MAX),
  /** Resume position, also when the page is empty. */
  cursor: z.string(),
  more: z.boolean(),
});
export type AttemptEventsPage = z.infer<typeof attemptEventsPageSchema>;

/** `?after=` of a publication's committed changes; the cursor is opaque. */
export const publicationChangesQuerySchema = z.strictObject({
  after: z.string().min(1).max(512).optional(),
});
export type PublicationChangesQuery = z.infer<
  typeof publicationChangesQuerySchema
>;

export const PUBLICATION_CHANGES_MAX = 50;

/** Collections bounds a path to 320 UTF-16 units and 1024 UTF-8 bytes, without controls. */
const committedPathSchema = z
  .string()
  .min(1)
  .max(320)
  .refine((path) => new TextEncoder().encode(path).length <= 1024)
  .refine((path) => !/\p{Cc}/u.test(path));

const committedVersionSchema = z.strictObject({
  versionId: z.uuid(),
  path: committedPathSchema,
});

export const publicationChangeSchema = z.strictObject({
  documentId: z.uuid(),
  /** `added`: entered this edition; `changed`: a new committed version, same path. */
  kind: z.enum(['added', 'removed', 'moved', 'changed']),
  before: committedVersionSchema.nullable(),
  after: committedVersionSchema.nullable(),
  /** The publication's role for the new version; null for a removal. */
  role: z.enum(['passage', 'supporting']).nullable(),
});
export type PublicationChange = z.infer<typeof publicationChangeSchema>;

/** One page of the documents a publication's edition added, removed, moved or changed. */
export const publicationChangesPageSchema = z.discriminatedUnion('state', [
  z.strictObject({
    state: z.literal('available'),
    publicationId: z.uuid(),
    sequence: positiveInt,
    baseEdition: nonNegativeInt,
    edition: positiveInt,
    provenance: z.enum(['generated', 'authored']),
    changes: z.array(publicationChangeSchema).max(PUBLICATION_CHANGES_MAX),
    nextCursor: z.string().min(1).max(512).nullable(),
  }),
  z.strictObject({
    state: z.literal('unavailable'),
    publicationId: z.uuid(),
    coverage: z.literal('corrupt'),
  }),
]);
export type PublicationChangesPage = z.infer<
  typeof publicationChangesPageSchema
>;

/** `?after=` of a selected attempt's expense rows; the cursor is opaque. */
export const attemptExpenseQuerySchema = z.strictObject({
  after: z.string().min(1).max(512).optional(),
});
export type AttemptExpenseQuery = z.infer<typeof attemptExpenseQuerySchema>;

export const ATTEMPT_EXPENSE_ROWS_MAX = 50;

/** Exact plain decimal text from Postgres numeric: up to 53 whole and 50 fractional digits, never a JS number. */
const decimalText = z.string().regex(/^(0|[1-9]\d{0,52})(\.\d{1,50})?$/);
/** Integer micro-USD text, up to 60 digits. */
const microText = z.string().regex(/^(0|[1-9]\d{0,59})$/);
const tokenTotalSchema = z.strictObject({
  measured: z.int().min(0),
  known: nonNegativeInt,
  unknown: nonNegativeInt,
  notFinal: nonNegativeInt,
});
const dispositionSchema = z.enum([
  'pending',
  'settled',
  'held',
  'uncertain',
  'conflict',
  'definitelyUnsent',
]);

export const attemptExpenseRowSchema = z.strictObject({
  usageOrdinal: positiveInt,
  /** Story Play's own step for this dispatch; null when none was written. */
  step: z
    .strictObject({
      stepId: z.string().min(1),
      logicalAttemptId: z.string().min(1).max(256),
      ordinal: positiveInt,
    })
    .nullable(),
  state: z.enum([
    'reserved',
    'dispatch_committed',
    'uncertain',
    'settled',
    'released',
  ]),
  disposition: dispositionSchema,
  held: z.boolean(),
  reservedMicrousd: microText,
  actualUsd: decimalText.nullable(),
  final: z
    .strictObject({
      source: z.enum(['guard', 'operator', 'runtime']),
      inputTokens: z.int().min(0).max(2147483647).nullable(),
      outputTokens: z.int().min(0).max(2147483647).nullable(),
    })
    .nullable(),
});
export type AttemptExpenseRow = z.infer<typeof attemptExpenseRowSchema>;

/** The selected attempt's recorded expense; one audited snapshot per page. */
export const attemptExpensePageSchema = z.discriminatedUnion('state', [
  z.strictObject({
    state: z.literal('available'),
    attemptId: z.uuid(),
    observedAt: z.iso.datetime(),
    transport: z.enum(['scripted', 'live']),
    closedToNew: z.boolean(),
    disposition: dispositionSchema,
    held: z.boolean(),
    capMicrousd: microText,
    bookedUsd: decimalText,
    settledMicrousd: microText,
    pendingMicrousd: microText,
    unreservedMicrousd: microText,
    holdMicrousd: microText,
    attemptCount: nonNegativeInt,
    states: z.strictObject({
      reserved: nonNegativeInt,
      dispatch_committed: nonNegativeInt,
      uncertain: nonNegativeInt,
      settled: nonNegativeInt,
      released: nonNegativeInt,
    }),
    inputTokens: tokenTotalSchema,
    outputTokens: tokenTotalSchema,
    allowance: z.discriminatedUnion('status', [
      z.strictObject({ status: z.literal('limit'), limitMicrousd: microText }),
      z.strictObject({ status: z.literal('not-recorded') }),
      z.strictObject({ status: z.literal('corrupt') }),
    ]),
    rows: z.array(attemptExpenseRowSchema).max(ATTEMPT_EXPENSE_ROWS_MAX),
    nextCursor: z.string().min(1).max(512).nullable(),
  }),
  /** No operation recorded for this attempt (fixture or missing evidence), or recorded facts are inconsistent. */
  z.strictObject({
    state: z.literal('unavailable'),
    attemptId: z.uuid(),
    coverage: z.enum(['not-recorded', 'corrupt']),
  }),
]);
export type AttemptExpensePage = z.infer<typeof attemptExpensePageSchema>;
