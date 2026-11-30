import { z } from 'zod';

const textEncoder = new TextEncoder();

const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const GENERATION_MAX = 9_007_199_254_740_991;
const INT31_MAX = 2_147_483_647;

declare const uuidBrand: unique symbol;
declare const accountIdBrand: unique symbol;
declare const clientKeyBrand: unique symbol;
declare const invocationIdBrand: unique symbol;
declare const sha256Brand: unique symbol;

declare const attachmentSetRefBrand: unique symbol;
declare const stageSealRefBrand: unique symbol;
declare const bodyRefBrand: unique symbol;
declare const resultRefBrand: unique symbol;
declare const preparedRefBrand: unique symbol;
declare const adoptionRefBrand: unique symbol;
declare const openingPreparationRefBrand: unique symbol;
declare const referencePreparationRefBrand: unique symbol;

const UUIDV4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

export type UUID = string & { readonly [uuidBrand]: typeof uuidBrand };
export type Sha256 = string & { readonly [sha256Brand]: typeof sha256Brand };
export type AccountId = string & { readonly [accountIdBrand]: typeof accountIdBrand };
export type ClientKey = string & { readonly [clientKeyBrand]: typeof clientKeyBrand };
export type InvocationId = string & { readonly [invocationIdBrand]: typeof invocationIdBrand };

export type AttachmentSetRef = Readonly<{
  id: UUID;
  digest: Sha256;
}> & { readonly [attachmentSetRefBrand]: typeof attachmentSetRefBrand };
export type StageSealRef = Readonly<{
  id: UUID;
  digest: Sha256;
}> & { readonly [stageSealRefBrand]: typeof stageSealRefBrand };
export type BodyRef = Readonly<{
  id: UUID;
  digest: Sha256;
}> & { readonly [bodyRefBrand]: typeof bodyRefBrand };
export type ResultRef = Readonly<{
  id: UUID;
  digest: Sha256;
}> & { readonly [resultRefBrand]: typeof resultRefBrand };
export type PreparedRef = Readonly<{
  id: UUID;
  digest: Sha256;
}> & { readonly [preparedRefBrand]: typeof preparedRefBrand };
export type AdoptionRef = Readonly<{
  id: UUID;
  digest: Sha256;
}> & { readonly [adoptionRefBrand]: typeof adoptionRefBrand };
export type OpeningPreparationRef = Readonly<{
  id: UUID;
  digest: Sha256;
}> & { readonly [openingPreparationRefBrand]: typeof openingPreparationRefBrand };
export type ReferencePreparationRef = Readonly<{
  id: UUID;
  digest: Sha256;
}> & { readonly [referencePreparationRefBrand]: typeof referencePreparationRefBrand };

export type RootRef = Readonly<{
  libraryId: UUID;
  rootId: UUID;
  digest: Sha256;
  format: 'library.root.v1';
}>;

export type RevisionRef = Readonly<{
  documentId: string;
  revisionId: string;
  generation: number;
}>;

export type ScopedRevision = Readonly<{
  storageScopeId: UUID;
  revision: RevisionRef;
}>;

export type MissionScope = Readonly<{
  ownerId: AccountId;
  campaignId: UUID;
  operationId: UUID;
  missionId: UUID;
}>;

export type KnowledgeView = Readonly<{
  storyRoot: RootRef;
  attachments: AttachmentSetRef;
}>;

export type SourceHandle = Readonly<{
  view: KnowledgeView;
  attachmentId: UUID;
  memberVersionId: UUID;
}>;

export type Purpose = 'world' | 'rules';

export type Role =
  | 'lore'
  | 'identity'
  | 'relationship'
  | 'narrative-thread'
  | 'private-possibility'
  | 'world-reference'
  | 'rule-reference'
  | 'premise'
  | 'creative-guidance'
  | 'orientation'
  | 'source-passage';

export type Authority = 'canon' | 'attributed' | 'noncanonical' | 'source';
export type Visibility = 'storyteller-private' | 'player-known';

export type ProjectionId = 'markdown.v1' | 'passage-text.v1';

export type EvidenceConsultation = Readonly<{
  handle: SourceHandle;
  relation: 'supports' | 'attributed-report' | 'inspiration';
  projectionId: ProjectionId;
  offset: number;
  length: number;
  consultationId: UUID;
  sliceSha256: Sha256;
}>;

export type EvidenceReservedScene = Readonly<{
  kind: 'reserved-scene';
  sceneId: UUID;
}>;

export type EvidenceRef = EvidenceConsultation | EvidenceReservedScene;

export type MemberMetadata = Readonly<{
  role: Role;
  authority: Authority;
  visibility: Visibility;
  title: string;
  provenance: readonly EvidenceRef[];
}>;

export type GrantTuple = readonly [UUID, UUID, number, UUID, number];

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

function isNfc(value: string): boolean {
  return value === value.normalize('NFC');
}

function hasNoNul(value: string): boolean {
  return !value.includes('\u0000');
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

function hasC0C1Control(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f || (code >= 0x80 && code <= 0x9f)) {
      return true;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      index += 1;
    }
  }
  return false;
}

function isPositiveSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1 && value <= MAX_SAFE;
}

function isNonnegativeSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_SAFE;
}

const uuidSchema = z.string().refine((value) => UUIDV4_RE.test(value), {
  message: 'UUID must be lowercase UUIDv4',
});

const sha256Schema = z.string().refine((value) => SHA256_RE.test(value), {
  message: 'SHA-256 must be lowercase 64 hex',
});

const opaqueIdSchema = z
  .string()
  .min(1)
  .superRefine((value, context) => {
    if (!hasNoNul(value)) {
      context.addIssue({ code: 'custom', message: 'Opaque ID must not contain U+0000' });
      return;
    }
  })
  .superRefine((value, context) => {
    if (utf8ByteLength(value) > 256) {
      context.addIssue({ code: 'custom', message: 'Opaque ID must be at most 256 UTF-8 bytes' });
    }
  });

const positiveSafeIntSchema = z
  .number()
  .refine(isPositiveSafeInteger, 'Expected positive safe integer');

const nonnegativeSafeIntSchema = z
  .number()
  .refine(isNonnegativeSafeInteger, 'Expected nonnegative safe integer');

const grantEpochSchema = z.number().int().min(1).max(INT31_MAX);

function parseBrandedUuid(value: unknown): UUID {
  return uuidSchema.parse(value) as UUID;
}

function parseBrandedSha256(value: unknown): Sha256 {
  return sha256Schema.parse(value) as Sha256;
}

type IdDigest = Readonly<{ id: UUID; digest: Sha256 }>;

const idDigestObjectSchema = z.strictObject({
  id: uuidSchema,
  digest: sha256Schema,
});

function parseIdDigest(value: unknown): IdDigest {
  const parsed = idDigestObjectSchema.parse(value);
  return {
    id: parsed.id as UUID,
    digest: parsed.digest as Sha256,
  };
}

export function parseUuid(value: unknown): UUID {
  return parseBrandedUuid(value);
}

export function parseSha256(value: unknown): Sha256 {
  return parseBrandedSha256(value);
}

export function parseAccountId(value: unknown): AccountId {
  return opaqueIdSchema.parse(value) as AccountId;
}

export function parseClientKey(value: unknown): ClientKey {
  return opaqueIdSchema.parse(value) as ClientKey;
}

export function parseInvocationId(value: unknown): InvocationId {
  return parseBrandedUuid(value) as unknown as InvocationId;
}

export function parseAttachmentSetRef(value: unknown): AttachmentSetRef {
  return parseIdDigest(value) as AttachmentSetRef;
}

export function parseStageSealRef(value: unknown): StageSealRef {
  return parseIdDigest(value) as StageSealRef;
}

export function parseBodyRef(value: unknown): BodyRef {
  return parseIdDigest(value) as BodyRef;
}

export function parseResultRef(value: unknown): ResultRef {
  return parseIdDigest(value) as ResultRef;
}

export function parsePreparedRef(value: unknown): PreparedRef {
  return parseIdDigest(value) as PreparedRef;
}

export function parseAdoptionRef(value: unknown): AdoptionRef {
  return parseIdDigest(value) as AdoptionRef;
}

export function parseOpeningPreparationRef(value: unknown): OpeningPreparationRef {
  return parseIdDigest(value) as OpeningPreparationRef;
}

export function parseReferencePreparationRef(value: unknown): ReferencePreparationRef {
  return parseIdDigest(value) as ReferencePreparationRef;
}

const rootRefSchema = z.strictObject({
  libraryId: uuidSchema,
  rootId: uuidSchema,
  digest: sha256Schema,
  format: z.literal('library.root.v1'),
});

export function parseRootRef(value: unknown): RootRef {
  const parsed = rootRefSchema.parse(value);
  return {
    libraryId: parsed.libraryId as UUID,
    rootId: parsed.rootId as UUID,
    digest: parsed.digest as Sha256,
    format: parsed.format,
  };
}

const revisionRefSchema = z.strictObject({
  documentId: uuidSchema,
  revisionId: sha256Schema,
  generation: z
    .number()
    .int()
    .min(1)
    .max(GENERATION_MAX),
});

export function parseRevisionRef(value: unknown): RevisionRef {
  return revisionRefSchema.parse(value);
}

const scopedRevisionSchema = z.strictObject({
  storageScopeId: uuidSchema,
  revision: revisionRefSchema,
});

export function parseScopedRevision(value: unknown): ScopedRevision {
  const parsed = scopedRevisionSchema.parse(value);
  return {
    storageScopeId: parsed.storageScopeId as UUID,
    revision: parsed.revision,
  };
}

const missionScopeSchema = z.strictObject({
  ownerId: opaqueIdSchema,
  campaignId: uuidSchema,
  operationId: uuidSchema,
  missionId: uuidSchema,
});

export function parseMissionScope(value: unknown): MissionScope {
  const parsed = missionScopeSchema.parse(value);
  return {
    ownerId: parsed.ownerId as AccountId,
    campaignId: parsed.campaignId as UUID,
    operationId: parsed.operationId as UUID,
    missionId: parsed.missionId as UUID,
  };
}

export function parseKnowledgeView(value: unknown): KnowledgeView {
  const parsed = z
    .strictObject({
      storyRoot: rootRefSchema,
      attachments: idDigestObjectSchema,
    })
  .parse(value);
  return {
    storyRoot: {
      libraryId: parsed.storyRoot.libraryId as UUID,
      rootId: parsed.storyRoot.rootId as UUID,
      digest: parsed.storyRoot.digest as Sha256,
      format: parsed.storyRoot.format,
    },
    attachments: {
      id: parsed.attachments.id as UUID,
      digest: parsed.attachments.digest as Sha256,
    } as AttachmentSetRef,
  };
}

export function parseSourceHandle(value: unknown): SourceHandle {
  const parsed = z
    .strictObject({
      view: z.unknown(),
      attachmentId: uuidSchema,
      memberVersionId: uuidSchema,
    })
    .parse(value);
  return {
    view: parseKnowledgeView(parsed.view),
    attachmentId: parsed.attachmentId as UUID,
    memberVersionId: parsed.memberVersionId as UUID,
  };
}

const roleSchema = z.enum([
  'lore',
  'identity',
  'relationship',
  'narrative-thread',
  'private-possibility',
  'world-reference',
  'rule-reference',
  'premise',
  'creative-guidance',
  'orientation',
  'source-passage',
]);

const authoritySchema = z.enum(['canon', 'attributed', 'noncanonical', 'source']);
const visibilitySchema = z.enum(['storyteller-private', 'player-known']);
const projectionIdSchema = z.enum(['markdown.v1', 'passage-text.v1']);

function evidenceIdentityKey(entry: EvidenceRef): string {
  if ('kind' in entry && entry.kind === 'reserved-scene') {
    return JSON.stringify(['reserved-scene', entry.sceneId]);
  }
  const consultation = entry as EvidenceConsultation;
  return JSON.stringify([
    consultation.handle.attachmentId,
    consultation.handle.memberVersionId,
    consultation.handle.view.storyRoot.libraryId,
    consultation.handle.view.storyRoot.rootId,
    consultation.handle.view.storyRoot.digest,
    consultation.handle.view.storyRoot.format,
    consultation.handle.view.attachments.id,
    consultation.handle.view.attachments.digest,
    consultation.relation,
    consultation.projectionId,
    consultation.offset,
    consultation.length,
    consultation.consultationId,
    consultation.sliceSha256,
  ]);
}

export function isAllowedMetadataTriple(
  role: Role,
  authority: Authority,
  visibility: Visibility,
): boolean {
  if (visibility === 'player-known') {
    return role === 'source-passage' && authority === 'canon' && visibility === 'player-known';
  }
  if (visibility !== 'storyteller-private') {
    return false;
  }
  if (role === 'lore') {
    return authority === 'canon' || authority === 'attributed';
  }
  if (role === 'identity' || role === 'relationship' || role === 'narrative-thread') {
    return authority === 'canon';
  }
  if (role === 'private-possibility') {
    return authority === 'noncanonical';
  }
  if (role === 'world-reference' || role === 'rule-reference') {
    return authority === 'source';
  }
  if (role === 'premise' || role === 'creative-guidance' || role === 'orientation') {
    return authority === 'source';
  }
  return false;
}

export function parseEvidenceRef(value: unknown): EvidenceRef {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new z.ZodError([
      { code: 'custom', message: 'Evidence must be an object', path: [] },
    ]);
  }
  const data = value as Record<string, unknown>;
  if ('kind' in data) {
    return z
      .strictObject({
        kind: z.literal('reserved-scene'),
        sceneId: uuidSchema,
      })
      .transform((parsed) => ({
        kind: 'reserved-scene' as const,
        sceneId: parsed.sceneId as UUID,
      }))
      .parse(data);
  }
  const parsed = z
    .strictObject({
      handle: z.unknown(),
      relation: z.enum(['supports', 'attributed-report', 'inspiration']),
      projectionId: projectionIdSchema,
      offset: nonnegativeSafeIntSchema,
      length: positiveSafeIntSchema,
      consultationId: uuidSchema,
      sliceSha256: sha256Schema,
    })
    .parse(data);
  return {
    handle: parseSourceHandle(parsed.handle),
    relation: parsed.relation,
    projectionId: parsed.projectionId,
    offset: parsed.offset,
    length: parsed.length,
    consultationId: parsed.consultationId as UUID,
    sliceSha256: parsed.sliceSha256 as Sha256,
  };
}

function validateProvenance(
  provenance: readonly EvidenceRef[],
  context: z.RefinementCtx,
): void {
  if (provenance.length > 32) {
    context.addIssue({
      code: 'custom',
      path: ['provenance'],
      message: 'Provenance must contain at most 32 entries',
    });
    return;
  }
  const seen = new Set<string>();
  for (const entry of provenance) {
    const key = evidenceIdentityKey(entry);
    if (seen.has(key)) {
      context.addIssue({
        code: 'custom',
        path: ['provenance'],
        message: 'Provenance must not contain duplicate evidence tuples',
      });
      return;
    }
    seen.add(key);
  }
}

const memberMetadataSchema = z
  .strictObject({
    role: roleSchema,
    authority: authoritySchema,
    visibility: visibilitySchema,
    title: z.string(),
    provenance: z.array(z.unknown()),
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
  .superRefine((value, context) => {
    try {
      parseTitle(value.title);
    } catch {
      context.addIssue({
        code: 'custom',
        path: ['title'],
        message: 'Title must be NFC valid scalar text within byte cap',
      });
    }
  })
  .transform((value) => {
    const provenance = value.provenance.map((entry) => parseEvidenceRef(entry));
    return {
      role: value.role,
      authority: value.authority,
      visibility: value.visibility,
      title: parseTitle(value.title),
      provenance,
    };
  })
  .superRefine((value, context) => {
    validateProvenance(value.provenance, context);
  });

export function parseMemberMetadata(value: unknown): MemberMetadata {
  return memberMetadataSchema.parse(value);
}

export function parseGrantTuple(value: unknown): GrantTuple {
  const parsed = z
    .tuple([
      uuidSchema,
      uuidSchema,
      grantEpochSchema,
      uuidSchema,
      grantEpochSchema,
    ])
    .parse(value);
  return [
    parsed[0] as UUID,
    parsed[1] as UUID,
    parsed[2],
    parsed[3] as UUID,
    parsed[4],
  ];
}

function validatePathSegments(raw: string, requireSuffix: boolean, context: z.RefinementCtx): void {
  if (!hasValidScalars(raw)) {
    context.addIssue({ code: 'custom', message: 'Path contains invalid Unicode' });
    return;
  }
  if (!isNfc(raw)) {
    context.addIssue({ code: 'custom', message: 'Path must be NFC' });
    return;
  }
  if (raw.includes('\\')) {
    context.addIssue({ code: 'custom', message: 'Path must not contain backslash' });
    return;
  }
  if (raw.startsWith('/') || raw.endsWith('/')) {
    context.addIssue({ code: 'custom', message: 'Path must not have leading or trailing slash' });
    return;
  }
  if (hasC0C1Control(raw)) {
    context.addIssue({ code: 'custom', message: 'Path must not contain C0/C1 controls' });
    return;
  }
  const byteLength = utf8ByteLength(raw);
  if (requireSuffix && (byteLength < 1 || byteLength > 320)) {
    context.addIssue({ code: 'custom', message: 'Path UTF-8 length must be 1..320' });
    return;
  }
  if (!requireSuffix && byteLength > 320) {
    context.addIssue({ code: 'custom', message: 'Directory prefix UTF-8 length must be at most 320' });
    return;
  }
  if (raw.length === 0) {
    if (requireSuffix) {
      context.addIssue({ code: 'custom', message: 'Path must not be empty' });
    }
    return;
  }
  const segments = raw.split('/');
  const nonempty = segments.filter((segment) => segment.length > 0);
  if (segments.some((segment) => segment.length === 0)) {
    context.addIssue({ code: 'custom', message: 'Path must not contain empty segments' });
    return;
  }
  if (nonempty.length > 16) {
    context.addIssue({ code: 'custom', message: 'Path must contain at most 16 segments' });
    return;
  }
  for (const segment of nonempty) {
    if (segment === '.' || segment === '..') {
      context.addIssue({ code: 'custom', message: 'Path must not contain . or .. segments' });
      return;
    }
    if (!hasNoNul(segment)) {
      context.addIssue({ code: 'custom', message: 'Path must not contain NUL' });
      return;
    }
  }
  if (requireSuffix) {
    if (!raw.endsWith('.md') && !raw.endsWith('.json')) {
      context.addIssue({ code: 'custom', message: 'Path must end with .md or .json' });
      return;
    }
    const base = nonempty[nonempty.length - 1] ?? '';
    if (base === 'manifest.json' || base === 'checksums.json') {
      context.addIssue({ code: 'custom', message: 'Reserved export path is not allowed' });
    }
  }
}

export function parseMemberPath(value: unknown): string {
  const schema = z.string().superRefine((raw, context) => {
    validatePathSegments(raw, true, context);
  });
  return schema.parse(value);
}

export function parseDirectoryPrefix(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  const schema = z.string().superRefine((raw, context) => {
    validatePathSegments(raw, false, context);
  });
  return schema.parse(value);
}

export function parseTitle(value: unknown): string {
  const schema = z
    .string()
    .superRefine((raw, context) => {
      if (!hasValidScalars(raw)) {
        context.addIssue({ code: 'custom', message: 'Title contains invalid Unicode' });
        return;
      }
      if (!isNfc(raw)) {
        context.addIssue({ code: 'custom', message: 'Title must be NFC' });
        return;
      }
      if (!hasNoNul(raw)) {
        context.addIssue({ code: 'custom', message: 'Title must not contain NUL' });
        return;
      }
      const bytes = utf8ByteLength(raw);
      if (bytes < 1 || bytes > 240) {
        context.addIssue({ code: 'custom', message: 'Title must be 1..240 UTF-8 bytes' });
      }
    });
  return schema.parse(value);
}

export function parseMetadataQuery(value: unknown): string {
  const schema = z
    .string()
    .superRefine((raw, context) => {
      if (!hasValidScalars(raw)) {
        context.addIssue({ code: 'custom', message: 'Query contains invalid Unicode' });
        return;
      }
      if (!isNfc(raw)) {
        context.addIssue({ code: 'custom', message: 'Query must be NFC' });
        return;
      }
      if (hasC0C1Control(raw)) {
        context.addIssue({ code: 'custom', message: 'Query must not contain controls' });
        return;
      }
      const bytes = utf8ByteLength(raw);
      if (bytes < 1 || bytes > 128) {
        context.addIssue({ code: 'custom', message: 'Query must be 1..128 UTF-8 bytes' });
      }
    });
  return schema.parse(value);
}

export const uuidParser = uuidSchema;
export const sha256Parser = sha256Schema;
export const rootRefParser = rootRefSchema;
export const revisionRefParser = revisionRefSchema;
export const scopedRevisionParser = scopedRevisionSchema;
export const missionScopeParser = missionScopeSchema;
export const memberMetadataParser = memberMetadataSchema;
export const purposeSchema = z.enum(['world', 'rules']);
export const roleParser = roleSchema;
export const authorityParser = authoritySchema;
export const visibilityParser = visibilitySchema;
export const projectionIdParser = projectionIdSchema;