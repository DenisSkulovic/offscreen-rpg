import { z } from 'zod';
import {
  type ArtifactRef,
  parseArtifactRef,
} from './knowledge.js';
import {
  type EvidenceRef,
  type InvocationId,
  type RevisionRef,
  type SourceHandle,
  parseEvidenceRef,
  parseInvocationId,
  parseMemberPath,
  parseRevisionRef,
  parseSourceHandle,
  parseTitle,
  sha256Parser,
  uuidParser,
} from './identity.js';

const textEncoder = new TextEncoder();
const BODY_MAX_BYTES = 32_768;
const MUTATION_CANDIDATE_ROLES = [
  'lore',
  'identity',
  'relationship',
  'narrative-thread',
  'private-possibility',
  'attributed-lore',
] as const;

export type MutationCandidateRole = (typeof MUTATION_CANDIDATE_ROLES)[number];

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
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

const RESERVED_ROOTS = new Set(['STORY_PROMPT.md', 'STORYTELLER_PROFILE.md', 'START.md']);
const RESERVED_PREFIXES = ['scenes/', 'system/', 'world/', 'rules/'] as const;

function rejectReservedMutationPath(path: string, context: z.RefinementCtx): void {
  for (const prefix of RESERVED_PREFIXES) {
    if (path === prefix.slice(0, -1) || path.startsWith(prefix)) {
      context.addIssue({
        code: 'custom',
        path: ['path'],
        message: 'Path is reserved for trusted genesis or authority content',
      });
      return;
    }
  }
  const base = path.includes('/') ? (path.slice(path.lastIndexOf('/') + 1) ?? path) : path;
  if (RESERVED_ROOTS.has(base)) {
    context.addIssue({
      code: 'custom',
      path: ['path'],
      message: 'Path is reserved for trusted genesis content',
    });
  }
}

export function parseMutationBody(value: unknown): string {
  const schema = z.string().superRefine((raw, context) => {
    if (!hasValidScalars(raw)) {
      context.addIssue({ code: 'custom', message: 'Body contains invalid Unicode' });
      return;
    }
    const bytes = utf8ByteLength(raw);
    if (bytes > BODY_MAX_BYTES) {
      context.addIssue({
        code: 'custom',
        message: 'Body must be at most 32768 UTF-8 bytes',
      });
    }
  });
  return schema.parse(value);
}

const provenanceSchema = z
  .array(z.unknown())
  .max(32)
  .superRefine((entries, context) => {
    const seen = new Set<string>();
    for (const entry of entries) {
      let parsed: EvidenceRef;
      try {
        parsed = parseEvidenceRef(entry);
      } catch {
        context.addIssue({ code: 'custom', message: 'Provenance entry is invalid' });
        return;
      }
      const key = JSON.stringify(parsed);
      if (seen.has(key)) {
        context.addIssue({
          code: 'custom',
          message: 'Provenance must not contain duplicate evidence tuples',
        });
        return;
      }
      seen.add(key);
    }
  })
  .transform((entries) => entries.map((entry) => parseEvidenceRef(entry)));

const mutationPathSchema = z.string().superRefine((raw, context) => {
  try {
    parseMemberPath(raw);
  } catch {
    context.addIssue({ code: 'custom', message: 'Path is invalid' });
    return;
  }
  rejectReservedMutationPath(raw, context);
});

const createScratchSchema = z
  .strictObject({
    kind: z.literal('create-scratch'),
    title: z.unknown(),
    body: z.unknown(),
  })
  .transform((value) => ({
    kind: 'create-scratch' as const,
    title: parseTitle(value.title),
    body: parseMutationBody(value.body),
  }));

const reviseScratchSchema = z
  .strictObject({
    kind: z.literal('revise-scratch'),
    artifact: z.unknown(),
    expectedRevision: z.unknown(),
    body: z.unknown(),
  })
  .transform((value) => ({
    kind: 'revise-scratch' as const,
    artifact: parseArtifactRef(value.artifact),
    expectedRevision: parseRevisionRef(value.expectedRevision),
    body: parseMutationBody(value.body),
  }));

const createCandidateSchema = z
  .strictObject({
    kind: z.literal('create-candidate'),
    path: z.unknown(),
    role: z.enum(MUTATION_CANDIDATE_ROLES),
    title: z.unknown(),
    provenance: provenanceSchema,
    body: z.unknown(),
  })
  .transform((value) => ({
    kind: 'create-candidate' as const,
    path: mutationPathSchema.parse(value.path),
    role: value.role,
    title: parseTitle(value.title),
    provenance: value.provenance,
    body: parseMutationBody(value.body),
  }));

const reviseMemberSchema = z
  .strictObject({
    kind: z.literal('revise-member'),
    source: z.unknown(),
    title: z.unknown(),
    provenance: provenanceSchema,
    body: z.unknown(),
  })
  .transform((value) => ({
    kind: 'revise-member' as const,
    source: parseSourceHandle(value.source),
    title: parseTitle(value.title),
    provenance: value.provenance,
    body: parseMutationBody(value.body),
  }));

const reviseCandidateSchema = z
  .strictObject({
    kind: z.literal('revise-candidate'),
    artifact: z.unknown(),
    expectedRevision: z.unknown(),
    title: z.unknown(),
    provenance: provenanceSchema,
    body: z.unknown(),
  })
  .transform((value) => ({
    kind: 'revise-candidate' as const,
    artifact: parseArtifactRef(value.artifact),
    expectedRevision: parseRevisionRef(value.expectedRevision),
    title: parseTitle(value.title),
    provenance: value.provenance,
    body: parseMutationBody(value.body),
  }));

const discardSchema = z
  .strictObject({
    kind: z.literal('discard'),
    artifact: z.unknown(),
  })
  .transform((value) => ({
    kind: 'discard' as const,
    artifact: parseArtifactRef(value.artifact),
  }));

const mutationSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('create-scratch'), title: z.unknown(), body: z.unknown() }),
  z.strictObject({
    kind: z.literal('revise-scratch'),
    artifact: z.unknown(),
    expectedRevision: z.unknown(),
    body: z.unknown(),
  }),
  z.strictObject({
    kind: z.literal('create-candidate'),
    path: z.unknown(),
    role: z.enum(MUTATION_CANDIDATE_ROLES),
    title: z.unknown(),
    provenance: z.array(z.unknown()),
    body: z.unknown(),
  }),
  z.strictObject({
    kind: z.literal('revise-member'),
    source: z.unknown(),
    title: z.unknown(),
    provenance: z.array(z.unknown()),
    body: z.unknown(),
  }),
  z.strictObject({
    kind: z.literal('revise-candidate'),
    artifact: z.unknown(),
    expectedRevision: z.unknown(),
    title: z.unknown(),
    provenance: z.array(z.unknown()),
    body: z.unknown(),
  }),
  z.strictObject({ kind: z.literal('discard'), artifact: z.unknown() }),
]);

export type Mutation =
  | Readonly<{ kind: 'create-scratch'; title: string; body: string }>
  | Readonly<{
      kind: 'revise-scratch';
      artifact: ArtifactRef;
      expectedRevision: RevisionRef;
      body: string;
    }>
  | Readonly<{
      kind: 'create-candidate';
      path: string;
      role: MutationCandidateRole;
      title: string;
      provenance: readonly EvidenceRef[];
      body: string;
    }>
  | Readonly<{
      kind: 'revise-member';
      source: SourceHandle;
      title: string;
      provenance: readonly EvidenceRef[];
      body: string;
    }>
  | Readonly<{
      kind: 'revise-candidate';
      artifact: ArtifactRef;
      expectedRevision: RevisionRef;
      title: string;
      provenance: readonly EvidenceRef[];
      body: string;
    }>
  | Readonly<{ kind: 'discard'; artifact: ArtifactRef }>;

export type MutationRequest = Readonly<{
  invocationId: InvocationId;
  expectedFence: number;
  mutation: Mutation;
}>;

const expectedFenceSchema = z.number().int().min(0).max(2_147_483_647);

export function parseMutation(value: unknown): Mutation {
  const parsed = mutationSchema.parse(value);
  switch (parsed.kind) {
    case 'create-scratch':
      return createScratchSchema.parse(parsed);
    case 'revise-scratch':
      return reviseScratchSchema.parse(parsed);
    case 'create-candidate':
      return createCandidateSchema.parse(parsed);
    case 'revise-member':
      return reviseMemberSchema.parse(parsed);
    case 'revise-candidate':
      return reviseCandidateSchema.parse(parsed);
    case 'discard':
      return discardSchema.parse(parsed);
  }
}

const mutationRequestSchema = z
  .strictObject({
    invocationId: uuidParser,
    expectedFence: expectedFenceSchema,
    mutation: z.unknown(),
  })
  .transform((value) => ({
    invocationId: parseInvocationId(value.invocationId),
    expectedFence: value.expectedFence,
    mutation: parseMutation(value.mutation),
  }));

export function parseMutationRequest(value: unknown): MutationRequest {
  return mutationRequestSchema.parse(value);
}