import { z } from 'zod';
import {
  type Authority,
  type GrantTuple,
  type InvocationId,
  type KnowledgeView,
  type MemberMetadata,
  type MissionScope,
  type Purpose,
  type ProjectionId,
  type RevisionRef,
  type Role,
  type RootRef,
  type Sha256,
  type SourceHandle,
  type UUID,
  type Visibility,
  parseDirectoryPrefix,
  parseGrantTuple,
  parseInvocationId,
  parseKnowledgeView,
  parseMemberMetadata,
  parseMemberPath,
  parseMetadataQuery,
  parseMissionScope,
  parseRevisionRef,
  parseRootRef,
  parseSourceHandle,
  parseTitle,
  isAllowedMetadataTriple,
  authorityParser,
  projectionIdParser,
  roleParser,
  sha256Parser,
  uuidParser,
  visibilityParser,
} from './identity.js';

const textEncoder = new TextEncoder();
const INT31_MAX = 2_147_483_647;

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

function isNonblankParagraph(value: string): boolean {
  return value.trim().length > 0;
}

function hasValidScalars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) {
        return false;
      }
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function isNfc(value: string): boolean {
  return value === value.normalize('NFC');
}

function hasNoNul(value: string): boolean {
  return !value.includes('\u0000');
}

function unicodeScalarCount(value: string): number {
  let count = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      index += 1;
    }
    count += 1;
  }
  return count;
}

function parsePassageTitle(value: unknown): string {
  const schema = z.string().superRefine((raw, context) => {
    if (!hasValidScalars(raw)) {
      context.addIssue({ code: 'custom', message: 'Passage title contains invalid Unicode' });
      return;
    }
    if (!isNfc(raw)) {
      context.addIssue({ code: 'custom', message: 'Passage title must be NFC' });
      return;
    }
    if (!hasNoNul(raw)) {
      context.addIssue({ code: 'custom', message: 'Passage title must not contain NUL' });
      return;
    }
    const bytes = utf8ByteLength(raw);
    if (bytes < 1 || bytes > 200) {
      context.addIssue({
        code: 'custom',
        message: 'Passage title must be 1..200 UTF-8 bytes',
      });
    }
  });
  return schema.parse(value);
}

export type ArtifactRef = Readonly<{
  stageId: UUID;
  artifactId: UUID;
  versionId: UUID;
}>;

export type Range = Readonly<{
  offset: number;
  length: number;
}>;

export type Slice = Readonly<{
  projectionId: ProjectionId;
  text: string;
  offset: number;
  actualLength: number;
  totalLength: number;
  nextOffset: number | null;
}>;

export type Descriptor = Readonly<{
  handle: SourceHandle;
  path: string;
  title: string;
  role: Role;
  authority: Authority;
  visibility: Visibility;
  revision: RevisionRef;
}>;

export type Shelf =
  | Readonly<{
      attachmentId: UUID;
      alias: 'story';
      purpose: 'story';
      root: RootRef;
    }>
  | Readonly<{
      attachmentId: UUID;
      alias: string;
      purpose: Purpose;
      root: RootRef;
      releaseId: UUID;
      label: string;
    }>;

export type Cursor = Readonly<{
  format: 'library.cursor.v1';
  scope: MissionScope;
  view: KnowledgeView;
  attachmentId: UUID;
  prefix: string;
  query: string | null;
  limit: number;
  grants: readonly GrantTuple[];
  lastPath: string;
}>;

export type BrowseInput = Readonly<{
  attachmentId: UUID;
  prefix?: string;
  limit: number;
  continuation?: Cursor;
}>;

export type FindInput = BrowseInput &
  Readonly<{
    query: string;
  }>;

export type Page = Readonly<{
  entries: readonly Descriptor[];
  continuation: Cursor | null;
}>;

export type ReadInput = Readonly<{
  handle: SourceHandle;
  offset: number;
  length: number;
}>;

export type ReadResult = Readonly<{
  descriptor: Descriptor;
  slice: Slice;
  sliceSha256: Sha256;
  scope: MissionScope;
  capturedGrantTuples: readonly GrantTuple[];
}>;

export type Selection =
  | Readonly<{ kind: 'member'; handle: SourceHandle }>
  | Readonly<{ kind: 'artifact'; artifact: ArtifactRef }>;

export type CompareInput = Readonly<{
  left: Selection;
  right: Selection;
}>;

export type CompareResult = Readonly<{
  sameRevision: boolean;
  sameContent: boolean;
  left: Slice;
  right: Slice;
}>;

export type ArtifactSummary =
  | Readonly<{
      kind: 'scratch';
      artifact: ArtifactRef;
      title: string;
      revision: RevisionRef;
    }>
  | Readonly<{
      kind: 'candidate';
      artifact: ArtifactRef;
      targetPath: string;
      baseVersionId: UUID | null;
      metadata: MemberMetadata;
      revision: RevisionRef;
    }>;

export type ArtifactRead = Readonly<{
  summary: ArtifactSummary;
  slice: Slice;
}>;

export type ConsultationRecord = Readonly<{
  consultationId: UUID;
  scope: MissionScope;
  handle: SourceHandle;
  projectionId: ProjectionId;
  offset: number;
  actualLength: number;
  sliceSha256: Sha256;
  capturedGrantTuples: readonly GrantTuple[];
}>;

export type Passage = Readonly<{
  title: string;
  paragraphs: readonly string[];
}>;

export type StageSnapshot = Readonly<{
  stageId: UUID;
  fence: number;
  state: 'open' | 'sealed' | 'adopted' | 'abandoned';
  pending: boolean;
  artifacts: readonly ArtifactSummary[];
}>;

export type MutationReceipt =
  | Readonly<{
      disposition: 'applied';
      invocationId: InvocationId;
      requestDigest: Sha256;
      settledFence: number;
      artifact: ArtifactSummary;
    }>
  | Readonly<{
      disposition: 'discarded' | 'superseded';
      invocationId: InvocationId;
    }>;

const limitSchema = z.number().int().min(1).max(64);
const fenceSchema = z.number().int().min(0).max(INT31_MAX);

const artifactRefSchema = z.strictObject({
  stageId: uuidParser,
  artifactId: uuidParser,
  versionId: uuidParser,
});

export function parseArtifactRef(value: unknown): ArtifactRef {
  const parsed = artifactRefSchema.parse(value);
  return {
    stageId: parsed.stageId as UUID,
    artifactId: parsed.artifactId as UUID,
    versionId: parsed.versionId as UUID,
  };
}

const rangeSchema = z.strictObject({
  offset: z.number().refine(
    (value) => Number.isSafeInteger(value) && value >= 0,
    'Offset must be a nonnegative safe integer',
  ),
  length: z.number().int().min(1).max(4096),
});

export function parseRange(value: unknown): Range {
  return rangeSchema.parse(value);
}

const sliceSchema = z
  .strictObject({
    projectionId: projectionIdParser,
    text: z.string(),
    offset: z.number().refine(
      (value) => Number.isSafeInteger(value) && value >= 0,
      'Slice offset must be a nonnegative safe integer',
    ),
    actualLength: z.number().refine(
      (value) => Number.isSafeInteger(value) && value >= 0,
      'actualLength must be a nonnegative safe integer',
    ),
    totalLength: z.number().refine(
      (value) => Number.isSafeInteger(value) && value >= 0,
      'totalLength must be a nonnegative safe integer',
    ),
    nextOffset: z
      .number()
      .refine((value) => Number.isSafeInteger(value) && value >= 0)
      .nullable(),
  })
  .superRefine((value, context) => {
    if (!hasValidScalars(value.text)) {
      context.addIssue({
        code: 'custom',
        path: ['text'],
        message: 'Slice text contains invalid Unicode',
      });
      return;
    }
    const bytes = utf8ByteLength(value.text);
    if (bytes > 16_384) {
      context.addIssue({
        code: 'custom',
        path: ['text'],
        message: 'Slice text must be at most 16384 UTF-8 bytes',
      });
    }
    const scalarCount = unicodeScalarCount(value.text);
    if (scalarCount !== value.actualLength) {
      context.addIssue({
        code: 'custom',
        path: ['actualLength'],
        message: 'actualLength must equal Unicode scalar count of text',
      });
    }
  });

export function parseSlice(value: unknown): Slice {
  return sliceSchema.parse(value);
}

const descriptorSchema = z
  .strictObject({
    handle: z.unknown(),
    path: z.unknown(),
    title: z.unknown(),
    role: roleParser,
    authority: authorityParser,
    visibility: visibilityParser,
    revision: z.unknown(),
  })
  .superRefine((value, context) => {
    if (!isAllowedMetadataTriple(value.role, value.authority, value.visibility)) {
      context.addIssue({
        code: 'custom',
        path: ['role'],
        message: 'Role, authority and visibility combination is not permitted',
      });
    }
  })
  .transform((value) => ({
    handle: parseSourceHandle(value.handle),
    path: parseMemberPath(value.path),
    title: parseTitle(value.title),
    role: value.role as Role,
    authority: value.authority as Authority,
    revision: parseRevisionRef(value.revision),
    visibility: value.visibility as Visibility,
  }));

export function parseDescriptor(value: unknown): Descriptor {
  return descriptorSchema.parse(value);
}

const storyShelfSchema = z.strictObject({
  attachmentId: uuidParser,
  alias: z.literal('story'),
  purpose: z.literal('story'),
  root: z.unknown(),
});

const referenceShelfSchema = z.strictObject({
  attachmentId: uuidParser,
  alias: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/)
    .superRefine((value, context) => {
      if (value === 'story') {
        context.addIssue({
          code: 'custom',
          message: 'Reference shelf alias must not be the reserved story alias',
        });
        return;
      }
      const bytes = utf8ByteLength(value);
      if (bytes < 1 || bytes > 32) {
        context.addIssue({
          code: 'custom',
          message: 'Alias must be 1..32 bytes',
        });
      }
    }),
  purpose: z.enum(['world', 'rules']),
  root: z.unknown(),
  releaseId: uuidParser,
  label: z.unknown(),
});

export function parseShelf(value: unknown): Shelf {
  const story = storyShelfSchema.safeParse(value);
  if (story.success) {
    return {
      attachmentId: story.data.attachmentId as UUID,
      alias: 'story',
      purpose: 'story',
      root: parseRootRef(story.data.root),
    };
  }
  const reference = referenceShelfSchema.parse(value);
  return {
    attachmentId: reference.attachmentId as UUID,
    alias: reference.alias,
    purpose: reference.purpose,
    root: parseRootRef(reference.root),
    releaseId: reference.releaseId as UUID,
    label: parseTitle(reference.label),
  };
}

export function parseCursor(value: unknown): Cursor {
  const parsed = z
    .strictObject({
      format: z.literal('library.cursor.v1'),
      scope: z.unknown(),
      view: z.unknown(),
      attachmentId: uuidParser,
      prefix: z.unknown(),
      query: z.string().nullable(),
      limit: limitSchema,
      grants: z.array(z.unknown()),
      lastPath: z.unknown(),
    })
    .parse(value);
  return {
    format: 'library.cursor.v1',
    scope: parseMissionScope(parsed.scope),
    view: parseKnowledgeView(parsed.view),
    attachmentId: parsed.attachmentId as UUID,
    prefix:
      parsed.prefix === undefined || parsed.prefix === null
        ? ''
        : parseDirectoryPrefix(parsed.prefix),
    query: parsed.query,
    limit: parsed.limit,
    grants: parsed.grants.map((entry) => parseGrantTuple(entry)),
    lastPath: parseMemberPath(parsed.lastPath),
  };
}

const browseInputSchema = z
  .strictObject({
    attachmentId: uuidParser,
    prefix: z.unknown().optional(),
    limit: limitSchema,
    continuation: z.unknown().optional(),
  })
  .transform((value) => {
    const parsed: BrowseInput = {
      attachmentId: value.attachmentId as UUID,
      prefix:
        value.prefix === undefined || value.prefix === null
          ? ''
          : parseDirectoryPrefix(value.prefix),
      limit: value.limit,
    };
    if (value.continuation !== undefined) {
      return { ...parsed, continuation: parseCursor(value.continuation) };
    }
    return parsed;
  });

export function parseBrowseInput(value: unknown): BrowseInput {
  return browseInputSchema.parse(value);
}

const findInputSchema = z
  .strictObject({
    attachmentId: uuidParser,
    prefix: z.unknown().optional(),
    limit: limitSchema,
    continuation: z.unknown().optional(),
    query: z.unknown(),
  })
  .transform((value) => {
    const parsed: FindInput = {
      attachmentId: value.attachmentId as UUID,
      prefix:
        value.prefix === undefined || value.prefix === null
          ? ''
          : parseDirectoryPrefix(value.prefix),
      limit: value.limit,
      query: parseMetadataQuery(value.query),
    };
    if (value.continuation !== undefined) {
      return { ...parsed, continuation: parseCursor(value.continuation) };
    }
    return parsed;
  });

export function parseFindInput(value: unknown): FindInput {
  return findInputSchema.parse(value);
}

const pageSchema = z
  .strictObject({
    entries: z.array(z.unknown()),
    continuation: z.unknown().nullable(),
  })
  .transform((value) => ({
    entries: value.entries.map((entry) => parseDescriptor(entry)),
    continuation:
      value.continuation === null ? null : parseCursor(value.continuation),
  }));

export function parsePage(value: unknown): Page {
  return pageSchema.parse(value);
}

const readInputSchema = z
  .strictObject({
    handle: z.unknown(),
    offset: z.number().refine(
      (value) => Number.isSafeInteger(value) && value >= 0,
      'Offset must be a nonnegative safe integer',
    ),
    length: z.number().int().min(1).max(4096),
  })
  .transform((value) => ({
    handle: parseSourceHandle(value.handle),
    offset: value.offset,
    length: value.length,
  }));

export function parseReadInput(value: unknown): ReadInput {
  return readInputSchema.parse(value);
}

const readResultSchema = z
  .strictObject({
    descriptor: z.unknown(),
    slice: z.unknown(),
    sliceSha256: sha256Parser,
    scope: z.unknown(),
    capturedGrantTuples: z.array(z.unknown()),
  })
  .transform((value) => ({
    descriptor: parseDescriptor(value.descriptor),
    slice: parseSlice(value.slice),
    sliceSha256: value.sliceSha256 as Sha256,
    scope: parseMissionScope(value.scope),
    capturedGrantTuples: value.capturedGrantTuples.map((entry) =>
      parseGrantTuple(entry),
    ),
  }));

export function parseReadResult(value: unknown): ReadResult {
  return readResultSchema.parse(value);
}

const selectionSchema = z.union([
  z
    .strictObject({
      kind: z.literal('member'),
      handle: z.unknown(),
    })
    .transform((value) => ({
      kind: 'member' as const,
      handle: parseSourceHandle(value.handle),
    })),
  z
    .strictObject({
      kind: z.literal('artifact'),
      artifact: z.unknown(),
    })
    .transform((value) => ({
      kind: 'artifact' as const,
      artifact: parseArtifactRef(value.artifact),
    })),
]);

export function parseSelection(value: unknown): Selection {
  return selectionSchema.parse(value);
}

const compareInputSchema = z
  .strictObject({
    left: z.unknown(),
    right: z.unknown(),
  })
  .transform((value) => ({
    left: parseSelection(value.left),
    right: parseSelection(value.right),
  }));

export function parseCompareInput(value: unknown): CompareInput {
  return compareInputSchema.parse(value);
}

const compareResultSchema = z
  .strictObject({
    sameRevision: z.boolean(),
    sameContent: z.boolean(),
    left: z.unknown(),
    right: z.unknown(),
  })
  .transform((value) => ({
    sameRevision: value.sameRevision,
    sameContent: value.sameContent,
    left: parseSlice(value.left),
    right: parseSlice(value.right),
  }));

export function parseCompareResult(value: unknown): CompareResult {
  return compareResultSchema.parse(value);
}

const artifactSummarySchema = z.union([
  z
    .strictObject({
      kind: z.literal('scratch'),
      artifact: z.unknown(),
      title: z.unknown(),
      revision: z.unknown(),
    })
    .transform((value) => ({
      kind: 'scratch' as const,
      artifact: parseArtifactRef(value.artifact),
      title: parseTitle(value.title),
      revision: parseRevisionRef(value.revision),
    })),
  z
    .strictObject({
      kind: z.literal('candidate'),
      artifact: z.unknown(),
      targetPath: z.unknown(),
      baseVersionId: uuidParser.nullable(),
      metadata: z.unknown(),
      revision: z.unknown(),
    })
    .transform((value) => ({
      kind: 'candidate' as const,
      artifact: parseArtifactRef(value.artifact),
      targetPath: parseMemberPath(value.targetPath),
      baseVersionId: value.baseVersionId as UUID | null,
      metadata: parseMemberMetadata(value.metadata),
      revision: parseRevisionRef(value.revision),
    })),
]);

export function parseArtifactSummary(value: unknown): ArtifactSummary {
  return artifactSummarySchema.parse(value);
}

const artifactReadSchema = z
  .strictObject({
    summary: z.unknown(),
    slice: z.unknown(),
  })
  .transform((value) => ({
    summary: parseArtifactSummary(value.summary),
    slice: parseSlice(value.slice),
  }));

export function parseArtifactRead(value: unknown): ArtifactRead {
  return artifactReadSchema.parse(value);
}

const consultationRecordSchema = z
  .strictObject({
    consultationId: uuidParser,
    scope: z.unknown(),
    handle: z.unknown(),
    projectionId: projectionIdParser,
    offset: z.number().refine(
      (value) => Number.isSafeInteger(value) && value >= 0,
      'Offset must be a nonnegative safe integer',
    ),
    actualLength: z.number().refine(
      (value) => Number.isSafeInteger(value) && value >= 0,
      'actualLength must be a nonnegative safe integer',
    ),
    sliceSha256: sha256Parser,
    capturedGrantTuples: z.array(z.unknown()),
  })
  .transform((value) => ({
    consultationId: value.consultationId as UUID,
    scope: parseMissionScope(value.scope),
    handle: parseSourceHandle(value.handle),
    projectionId: value.projectionId,
    offset: value.offset,
    actualLength: value.actualLength,
    sliceSha256: value.sliceSha256 as Sha256,
    capturedGrantTuples: value.capturedGrantTuples.map((entry) =>
      parseGrantTuple(entry),
    ),
  }));

export function parseConsultationRecord(value: unknown): ConsultationRecord {
  return consultationRecordSchema.parse(value);
}

const passageSchema = z
  .strictObject({
    title: z.unknown(),
    paragraphs: z.array(z.string()),
  })
  .superRefine((value, context) => {
    try {
      parsePassageTitle(value.title);
    } catch {
      context.addIssue({
        code: 'custom',
        path: ['title'],
        message: 'Passage title must be valid indexed passage title text',
      });
    }
    if (value.paragraphs.length < 1 || value.paragraphs.length > 64) {
      context.addIssue({
        code: 'custom',
        path: ['paragraphs'],
        message: 'Passage must contain 1..64 paragraphs',
      });
    }
    let combined = 0;
    for (const [index, paragraph] of value.paragraphs.entries()) {
      if (!isNonblankParagraph(paragraph)) {
        context.addIssue({
          code: 'custom',
          path: ['paragraphs', index],
          message: 'Passage paragraphs must be nonblank',
        });
      }
      const bytes = utf8ByteLength(paragraph);
      if (bytes > 4096) {
        context.addIssue({
          code: 'custom',
          path: ['paragraphs', index],
          message: 'Passage paragraph must be at most 4096 UTF-8 bytes',
        });
      }
      combined += bytes;
    }
    if (combined > 65_536) {
      context.addIssue({
        code: 'custom',
        path: ['paragraphs'],
        message: 'Passage paragraphs combined must be at most 65536 UTF-8 bytes',
      });
    }
  })
  .transform((value) => ({
    title: parsePassageTitle(value.title),
    paragraphs: value.paragraphs as readonly string[],
  }));

export function parsePassage(value: unknown): Passage {
  return passageSchema.parse(value);
}

const stageSnapshotSchema = z
  .strictObject({
    stageId: uuidParser,
    fence: fenceSchema,
    state: z.enum(['open', 'sealed', 'adopted', 'abandoned']),
    pending: z.boolean(),
    artifacts: z.array(z.unknown()),
  })
  .transform((value) => ({
    stageId: value.stageId as UUID,
    fence: value.fence,
    state: value.state,
    pending: value.pending,
    artifacts: value.artifacts.map((entry) => parseArtifactSummary(entry)),
  }));

export function parseStageSnapshot(value: unknown): StageSnapshot {
  return stageSnapshotSchema.parse(value);
}

const mutationReceiptSchema = z.union([
  z
    .strictObject({
      disposition: z.literal('applied'),
      invocationId: z.unknown(),
      requestDigest: sha256Parser,
      settledFence: fenceSchema,
      artifact: z.unknown(),
    })
    .transform((value) => ({
      disposition: 'applied' as const,
      invocationId: parseInvocationId(value.invocationId),
      requestDigest: value.requestDigest as Sha256,
      settledFence: value.settledFence,
      artifact: parseArtifactSummary(value.artifact),
    })),
  z
    .strictObject({
      disposition: z.enum(['discarded', 'superseded']),
      invocationId: z.unknown(),
    })
    .transform((value) => ({
      disposition: value.disposition,
      invocationId: parseInvocationId(value.invocationId),
    })),
]);

export function parseMutationReceipt(value: unknown): MutationReceipt {
  return mutationReceiptSchema.parse(value);
}

export const artifactRefParser = artifactRefSchema;
export const rangeParser = rangeSchema;
export const sliceParser = sliceSchema;
export const descriptorParser = descriptorSchema;
export const browseInputParser = browseInputSchema;
export const findInputParser = findInputSchema;
export const pageParser = pageSchema;
export const readInputParser = readInputSchema;
export const readResultParser = readResultSchema;
export const selectionParser = selectionSchema;
export const compareInputParser = compareInputSchema;
export const compareResultParser = compareResultSchema;
export const artifactSummaryParser = artifactSummarySchema;
export const artifactReadParser = artifactReadSchema;
export const consultationRecordParser = consultationRecordSchema;
export const passageParser = passageSchema;
export const stageSnapshotParser = stageSnapshotSchema;
export const mutationReceiptParser = mutationReceiptSchema;