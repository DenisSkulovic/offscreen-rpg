import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { bindLocalTool, describeTool } from '@offscreen/agents/composition';
import type { ExecutionDefinition } from '@offscreen/agents/turn';
import {
  admissionCompositionDigest,
  admittedCompositionHolds,
  compositionDigest,
  compositionMatches,
  type Composition,
} from '../../src/writing/composition-digest.js';
import { writerToolDefinition } from '../../src/writing/admission-tools.js';
import {
  WRITER_PURPOSES,
  type WriterPurpose,
} from '../../src/writing/policy.js';
import { writerAdmissionPolicy } from '../../src/writing/route-policy.js';

const composition: Composition = {
  profileRevisionId: 'rev-1',
  skillVersionIds: ['skill-b', 'skill-a'],
  toolBindingVersion: 'tools-1',
  writerPolicyVersion: 'policy-1',
  routeId: 'writer',
  routeVersion: '1',
  caps: { capMicrousd: '100', maxSteps: 8, maxPhysicalDispatches: 12 },
};

test('the digest ignores skill order and does not reorder the input', () => {
  assert.match(compositionDigest(composition), /^[0-9a-f]{64}$/);
  assert.equal(
    compositionDigest(composition),
    compositionDigest({
      ...composition,
      skillVersionIds: ['skill-a', 'skill-b'],
    }),
  );
  assert.deepEqual(composition.skillVersionIds, ['skill-b', 'skill-a']);
});

test('every part of the composition changes the digest', () => {
  const changes: Partial<Composition>[] = [
    { profileRevisionId: 'rev-2' },
    { skillVersionIds: ['skill-a'] },
    { toolBindingVersion: 'tools-2' },
    { writerPolicyVersion: 'policy-2' },
    { routeId: 'other' },
    { routeVersion: '2' },
    { caps: { ...composition.caps, capMicrousd: '101' } },
    { caps: { ...composition.caps, maxSteps: 9 } },
    { caps: { ...composition.caps, maxPhysicalDispatches: 13 } },
  ];
  const digests = changes.map((change) =>
    compositionDigest({ ...composition, ...change }),
  );
  assert.equal(
    new Set([compositionDigest(composition), ...digests]).size,
    changes.length + 1,
  );
});

// --- Composition integrity (AGT-A01-01) ---

const ROUTE = {
  transport: 'scripted',
  routeId: 'route',
  routeVersion: '1',
  providerId: 'provider',
  modelId: 'model',
  issuer: 'issuer',
  billingNamespace: 'ns',
  endpoint: 'https://provider.invalid/v1',
  priceVersion: '1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '1',
    outputMicrousdPerMillionTokens: '1',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
} as const;
const CAP_MICROUSD = {
  initialization: '100',
  opening: '100',
  continuation: '100',
};
const policy = writerAdmissionPolicy({ ...ROUTE, capMicrousd: CAP_MICROUSD });
type Capture = Parameters<typeof admissionCompositionDigest>[2];
const captureOf = (skillVersionIds: string[]) =>
  ({ profile: { revisionId: 'rev-1', skillVersionIds } }) as unknown as Capture;

/** The pre-AGT-A01-01 digest of the same admission. */
function legacyDigest(purpose: WriterPurpose, capture: Capture, p = policy) {
  const selected = p[purpose];
  return compositionDigest({
    profileRevisionId: capture.profile.revisionId,
    skillVersionIds: [...capture.profile.skillVersionIds],
    toolBindingVersion: selected.toolBindingVersion,
    writerPolicyVersion: selected.writerPolicyVersion,
    routeId: selected.routeId,
    routeVersion: selected.routeVersion,
    caps: {
      capMicrousd: selected.capMicrousd,
      maxSteps: selected.maxSteps,
      maxPhysicalDispatches: selected.maxPhysicalDispatches,
    },
  });
}

/** One tool of `definition` rebuilt with a changed contract. */
function alteredTool(
  definition: ExecutionDefinition,
  name: string,
  change: {
    description?: string;
    schema?: z.ZodType;
    version?: string;
    kind?: 'read' | 'write';
  },
): ExecutionDefinition {
  const binding = bindLocalTool(
    {
      name,
      description: change.description ?? 'A tool.',
      kind: change.kind ?? 'write',
      inputSchema: change.schema ?? z.strictObject({ a: z.string() }),
      outputSchema: z.strictObject({}),
    },
    async () => ({}),
  );
  const base = describeTool({ binding, version: '1.0.0' });
  const next = describeTool({ binding, version: change.version ?? '1.0.0' });
  assert.ok(change.version === undefined || base.digest !== next.digest);
  return {
    ...definition,
    tools: definition.tools.map((t) => (t.name === name ? next : t)),
  };
}

test('current and legacy admissions of the actual writer tools hold, for every purpose', async () => {
  for (const purpose of WRITER_PURPOSES) {
    for (const skills of [[], ['skill-a']]) {
      const capture = captureOf(skills);
      const actual = await writerToolDefinition(purpose, skills.length > 0);
      const current = await admissionCompositionDigest(
        policy,
        purpose,
        capture,
      );
      assert.match(current, /^[0-9a-f]{64}$/);
      assert.notEqual(current, legacyDigest(purpose, capture));
      assert.equal(
        compositionMatches({
          stored: current,
          policy: policy,
          purpose: purpose,
          capture: capture,
          tools: actual,
        }),
        true,
      );
      // The frozen baseline fingerprints are exactly today's tools.
      assert.equal(
        compositionMatches({
          stored: legacyDigest(purpose, capture),
          policy: policy,
          purpose: purpose,
          capture: capture,
          tools: actual,
        }),
        true,
        `${purpose} ${skills.length}`,
      );
      assert.equal(
        await admittedCompositionHolds(current, policy, purpose, capture),
        true,
      );
    }
  }
});

test('a changed schema, description, version, kind, terminal, skill set or policy is refused', async () => {
  const capture = captureOf([]);
  const actual = await writerToolDefinition('opening', false);
  const current = await admissionCompositionDigest(policy, 'opening', capture);
  const legacy = legacyDigest('opening', capture);
  const changes: [string, ExecutionDefinition][] = [
    [
      'schema',
      alteredTool(actual, 'submit_proposal', {
        schema: z.strictObject({ b: z.string() }),
      }),
    ],
    [
      'description',
      alteredTool(actual, 'submit_proposal', { description: 'Other.' }),
    ],
    ['version', alteredTool(actual, 'submit_proposal', { version: '1.0.1' })],
    ['kind', alteredTool(actual, 'read_file', { kind: 'write' })],
    ['terminal', { ...actual, terminal: { tool: 'write_file' } }],
    ['skills', await writerToolDefinition('opening', true)],
    [
      'limits',
      {
        ...actual,
        limits: { ...actual.limits, maxSteps: actual.limits.maxSteps + 1 },
      },
    ],
    ['order', { ...actual, tools: [...actual.tools].reverse() }],
  ];
  for (const [what, tools] of changes) {
    for (const stored of [current, legacy]) {
      assert.equal(
        compositionMatches({
          stored: stored,
          policy: policy,
          purpose: 'opening',
          capture: capture,
          tools: tools,
        }),
        false,
        what,
      );
    }
  }
  // Policy and configuration: another route or cap, another profile revision or skill set.
  const other = writerAdmissionPolicy({
    ...ROUTE,
    capMicrousd: { ...CAP_MICROUSD, opening: '7' },
  });
  for (const stored of [current, legacy]) {
    assert.equal(
      compositionMatches({
        stored: stored,
        policy: other,
        purpose: 'opening',
        capture: capture,
        tools: actual,
      }),
      false,
    );
    assert.equal(
      compositionMatches({
        stored: stored,
        policy: policy,
        purpose: 'opening',
        capture: captureOf(['skill-a']),
        tools: actual,
      }),
      false,
    );
  }
  // An invalid digest, and no digest at all.
  for (const stored of ['0'.repeat(64), null]) {
    assert.equal(
      compositionMatches({
        stored: stored,
        policy: policy,
        purpose: 'opening',
        capture: capture,
        tools: actual,
      }),
      false,
    );
  }
});
