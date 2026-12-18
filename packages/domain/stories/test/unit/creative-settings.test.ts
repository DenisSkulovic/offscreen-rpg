import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writerFacingSettingsSchema } from '@offscreen/storyteller';
import {
  CREATIVE_SETTINGS_LIMITS,
  creativeSettingsInputSchema,
  expandPreset,
  type Invention,
} from '../../src/schemas.js';
import {
  resolveEffectiveSettings,
  storedCreativeSettingsSchema,
  validateSettings,
  type StoredCreativeSettings,
} from '../../src/configuration/creative-settings.js';

// Bell Beneath the Tide ceiling (starter-content CATALOGUE).
const BELL: Invention = {
  characters: 'broad',
  places: 'compatible-additions',
  groups: 'compatible-additions',
  worldElements: 'compatible-additions',
  history: 'broad',
};
const CANON: Invention = {
  characters: 'reference-only',
  places: 'reference-only',
  groups: 'reference-only',
  worldElements: 'reference-only',
  history: 'reference-only',
};

const stored = (
  part: Partial<StoredCreativeSettings> = {},
): StoredCreativeSettings => ({
  overrides: {},
  invention: CANON,
  inventionPreset: 'canon-bound',
  inventionCeiling: BELL,
  locks: [],
  ...part,
});

test('the three presets expand under the Bell ceiling; custom expands to nothing', () => {
  assert.deepEqual(expandPreset('canon-bound', BELL), CANON);
  assert.deepEqual(expandPreset('grounded-expansion', BELL), {
    characters: 'compatible-additions',
    places: 'compatible-additions',
    groups: 'reference-only',
    worldElements: 'compatible-additions',
    history: 'reference-only',
  });
  assert.deepEqual(expandPreset('open-world', BELL), BELL);
  assert.equal(expandPreset('custom', BELL), undefined);
  // A preset never widens a narrower ceiling.
  assert.deepEqual(expandPreset('grounded-expansion', CANON), CANON);
  assert.deepEqual(expandPreset('open-world', CANON), CANON);
});

test('each named preset validates against its own expansion', () => {
  for (const preset of [
    'canon-bound',
    'grounded-expansion',
    'open-world',
  ] as const) {
    const invention = expandPreset(preset, BELL);
    assert.ok(invention);
    assert.deepEqual(
      validateSettings({ invention, inventionPreset: preset }, BELL, []),
      { kind: 'ok' },
    );
  }
});

test('a value above the ceiling is refused', () => {
  const ceiling: Invention = { ...BELL, characters: 'compatible-additions' };
  assert.deepEqual(
    validateSettings(
      {
        invention: { ...CANON, characters: 'broad' },
        inventionPreset: 'custom',
      },
      ceiling,
      [],
    ),
    {
      kind: 'invalid-settings',
      issues: [{ code: 'above-ceiling', domain: 'characters' }],
    },
  );
});

test('a named preset whose values differ from its expansion is a conflict', () => {
  assert.deepEqual(
    validateSettings(
      {
        invention: { ...BELL, history: 'reference-only' },
        inventionPreset: 'open-world',
      },
      BELL,
      [],
    ),
    {
      kind: 'invalid-settings',
      issues: [{ code: 'preset-conflict', domain: 'history' }],
    },
  );
});

test('a locked domain must equal the release value, and fails closed without one', () => {
  const locks = ['invention.places'];
  const next = { invention: CANON, inventionPreset: 'custom' as const };
  const refused = {
    kind: 'invalid-settings',
    issues: [{ code: 'locked-value', domain: 'places' }],
  };
  assert.deepEqual(
    validateSettings(next, BELL, locks, { places: 'reference-only' }),
    { kind: 'ok' },
  );
  assert.deepEqual(
    validateSettings(next, BELL, locks, { places: 'compatible-additions' }),
    refused,
  );
  assert.deepEqual(validateSettings(next, BELL, locks), refused);
});

test('a lock outside the vocabulary is unsupported and unstorable', () => {
  assert.deepEqual(
    validateSettings({ invention: CANON, inventionPreset: 'custom' }, BELL, [
      'pace',
    ]),
    {
      kind: 'invalid-settings',
      issues: [{ code: 'unsupported-lock', lock: 'pace' }],
    },
  );
  assert.equal(
    storedCreativeSettingsSchema.safeParse(stored({ locks: ['pace'] })).success,
    false,
  );
  assert.equal(
    storedCreativeSettingsSchema.safeParse(
      stored({ locks: ['invention.places', 'invention.places'] }),
    ).success,
    false,
  );
  assert.equal(
    storedCreativeSettingsSchema.safeParse(
      stored({ locks: ['invention.places'] }),
    ).success,
    true,
  );
});

test('the stored schema is strict and requires the ceiling and the locks', () => {
  const valid = stored();
  assert.equal(storedCreativeSettingsSchema.safeParse(valid).success, true);
  for (const value of [
    { ...valid, inventionCeiling: undefined },
    { ...valid, locks: undefined },
    { ...valid, extra: true },
  ]) {
    assert.equal(storedCreativeSettingsSchema.safeParse(value).success, false);
  }
});

test('the client schema is strict, takes no locks and allows an absent ceiling', () => {
  const input = {
    overrides: {},
    invention: CANON,
    inventionPreset: 'canon-bound',
  };
  assert.equal(creativeSettingsInputSchema.safeParse(input).success, true);
  for (const extra of [
    { locks: [] },
    { invention: { ...CANON, pace: 'broad' } },
    { invention: { ...CANON, places: 3 } },
    { inventionPreset: 'sandbox' },
    { overrides: { pace: {} } },
  ]) {
    assert.equal(
      creativeSettingsInputSchema.safeParse({ ...input, ...extra }).success,
      false,
      JSON.stringify(extra),
    );
  }
});

test('a NUL in an override is refused by the Storyteller schema', () => {
  const overrides = { tone: { tags: [], guidance: 'a\0b' } };
  assert.equal(
    creativeSettingsInputSchema.safeParse({
      overrides,
      invention: CANON,
      inventionPreset: 'canon-bound',
    }).success,
    false,
  );
  assert.equal(
    storedCreativeSettingsSchema.safeParse(stored({ overrides })).success,
    false,
  );
});

test('an override replaces its whole field and keeps the profile’s other fields', () => {
  const defaults = {
    tone: { tags: ['wry'], guidance: 'dry' },
    dramaticRhythm: { policy: 'quiet' as const },
  };
  const effective = resolveEffectiveSettings(
    defaults,
    stored({ overrides: { tone: { tags: ['grim'] } } }),
  );
  // `guidance` from the profile's tone is not merged into the override.
  assert.deepEqual(effective.writerFacing, {
    tone: { tags: ['grim'] },
    dramaticRhythm: { policy: 'quiet' },
  });
  assert.deepEqual(effective.permissions, {
    invention: CANON,
    inventionPreset: 'canon-bound',
    inventionCeiling: BELL,
    locks: [],
  });
});

test('null profile defaults give the overrides alone, with nothing invented', () => {
  const overrides = { surpriseCharacter: { guidance: 'gentle' } };
  assert.deepEqual(
    resolveEffectiveSettings(null, stored({ overrides })).writerFacing,
    overrides,
  );
  assert.deepEqual(resolveEffectiveSettings(null, stored()).writerFacing, {});
});

test('the published limits are the bounds the Storyteller schema enforces', () => {
  const limits = CREATIVE_SETTINGS_LIMITS;
  const accepts = (value: unknown) =>
    writerFacingSettingsSchema.safeParse(value).success;
  const tags = (count: number, units: number) =>
    Array.from({ length: count }, (_, i) => String(i).padEnd(units, 'x'));
  const atAndOver = (limit: number, build: (n: number) => unknown) => {
    assert.equal(accepts(build(limit)), true, JSON.stringify(build(limit)));
    assert.equal(accepts(build(limit + 1)), false, `over ${String(limit)}`);
  };

  atAndOver(limits.tone.tags, (n) => ({ tone: { tags: tags(n, 2) } }));
  atAndOver(limits.tone.tagUnits, (n) => ({ tone: { tags: tags(1, n) } }));
  atAndOver(limits.tone.guidanceUnits, (n) => ({
    tone: { tags: [], guidance: 'x'.repeat(n) },
  }));
  atAndOver(limits.activityEmphasis.tags, (n) => ({
    activityEmphasis: { ordered: tags(n, 2) },
  }));
  atAndOver(limits.activityEmphasis.tagUnits, (n) => ({
    activityEmphasis: { ordered: tags(1, n) },
  }));
  atAndOver(limits.activityEmphasis.guidanceUnits, (n) => ({
    activityEmphasis: { ordered: [], guidance: 'x'.repeat(n) },
  }));
  atAndOver(limits.dramaticRhythm.guidanceUnits, (n) => ({
    dramaticRhythm: { policy: 'quiet', guidance: 'x'.repeat(n) },
  }));
  atAndOver(limits.narrativeInitiative.guidanceUnits, (n) => ({
    narrativeInitiative: { policy: 'none', guidance: 'x'.repeat(n) },
  }));
  atAndOver(limits.surpriseCharacter.guidanceUnits, (n) => ({
    surpriseCharacter: { guidance: 'x'.repeat(n) },
  }));
});
