// Specification: a prepared start accepts only the customization its experience exposes (SP-13).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { customizationOffered } from '../../../src/renewal/commands/offered.js';
import type { Customization } from '../../../src/renewal/schemas/index.js';

const recommended = {
  characters: 'compatible-additions',
  places: 'reference-only',
  groups: 'reference-only',
  worldElements: 'reference-only',
  history: 'compatible-additions',
} as const;

const experience = (adjustments: string[]) => ({
  adjustments,
  recommendedInvention: recommended,
  inventionPreset: 'custom' as const,
});

interface Change {
  overrides?: Customization['overrides'];
  invention?: Partial<Customization['invention']>;
  inventionPreset?: Customization['inventionPreset'];
}

const customization = (change: Change = {}): Customization => ({
  overrides: change.overrides ?? {},
  invention: { ...recommended, ...change.invention },
  inventionPreset: change.inventionPreset ?? 'custom',
});

it('SP-13 the recommended settings are offered by an experience that exposes nothing', () => {
  assert.equal(customizationOffered(experience([]), customization()), true);
});

it('SP-13 writer settings are offered only when the experience exposes them', () => {
  const tone: Change = { overrides: { tone: { tags: ['wry'] } } };
  assert.equal(
    customizationOffered(experience([]), customization(tone)),
    false,
  );
  assert.equal(
    customizationOffered(experience(['writer-settings']), customization(tone)),
    true,
  );
});

it('SP-13 an invention level is offered only for a domain the experience exposes', () => {
  const places: Change = { invention: { places: 'broad' } };
  assert.equal(
    customizationOffered(
      experience(['invention.characters']),
      customization(places),
    ),
    false,
  );
  assert.equal(
    customizationOffered(
      experience(['invention.places']),
      customization(places),
    ),
    true,
  );
});

it('SP-13 another preset is offered only with an exposed invention adjustment', () => {
  const preset: Change = { inventionPreset: 'open-world' };
  assert.equal(
    customizationOffered(
      experience(['writer-settings']),
      customization(preset),
    ),
    false,
  );
  assert.equal(
    customizationOffered(
      experience(['invention.places']),
      customization(preset),
    ),
    true,
  );
});
