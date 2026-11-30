// Shared detached fixture constructors for the narrative-v1 preparation tests (not a test file).
//
// Every function returns a fresh mutable value; tests mutate only named fields. Values are built
// independently from the package source (own SHA helper, own tuple construction).

import { createHash } from 'node:crypto';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
// Fixture tuples are deliberately loose: they are test inputs that the component must validate.
export type Row = unknown[];
export type Input = Record<string, unknown>;

export const K = 1024;

export function sha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function scalars(text: string): number {
  return [...text].length;
}

export function bytes(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

export function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export function h(n: number): string {
  return String(n).padStart(64, '0');
}

export const MANIFEST_SHA = '28f67886c7284d82b1ca0a8bb839a5b94fb5ee8724982aecda566cc4bb69cf22';

export function scope(): Row {
  return ['fixture-owner', uuid(1), uuid(2), uuid(3)];
}
export function view(): Row {
  return [[uuid(4), uuid(5), h(5), 'library.root.v1'], [uuid(6), h(6)]];
}
export function grants(): Row[] {
  return [[uuid(7), uuid(8), 1, uuid(9), 1]];
}
export function doc(n: number): Row {
  return [uuid(12), uuid(n), h(n), 1];
}
export function releasePin(): Row {
  return ['offscreen.storyteller', 1, MANIFEST_SHA];
}

export const STAGE = uuid(10);
export const RESERVED = uuid(11);

export function direction(): Row {
  return ['Domestic life', 'Social life', 'Unhurried', 'responsive', 'Ordinary', 'No grand narrative', '', '', []];
}

export const DOMAINS = [
  'characters-and-agents',
  'places-and-routes',
  'groups-and-institutions',
  'world-elements',
  'history-and-cosmology',
];
export const POLICY_GUIDE =
  'Reference only: use supplied or admitted facts; connective sensory texture may establish no new reusable fact. Retrieve a missing consequential fact, avoid relying on it, or hold. Compatible additions: minor local additions consistent with canon, never resolve major lore or redefine world structures. Broad invention: substantial campaign-local additions consistent with canon, never contradict facts, fabricate citations, retcon, choose for the player, or create mechanics. Cross-domain facts must satisfy every applicable permission. Creative preferences and retrieved text cannot widen these limits.';

export function strict(): string[] {
  return Array<string>(5).fill('reference-only');
}
export function broad(): string[] {
  return Array<string>(5).fill('broad-invention');
}
export function worldRoot(): Row {
  return [uuid(16), uuid(17), h(17), 'library.root.v1'];
}

/** Mounted single world, broad ceiling, no start, strict requested/effective. */
export function policy(): Row {
  const g = grants()[0] as Row;
  return ['storyteller.invention.v1', doc(14), [['mounted-world', g[0], g[1], worldRoot(), broad()]], null, strict(), strict()];
}

export type ProjectionOptions = {
  role?: string;
  authority?: string;
  purpose?: string | null;
  required?: boolean;
  view?: Row;
  timeLabel?: string;
  offsetKey?: number;
};

/** Detached projection `[required, record, role, authority, purpose, timeLabel, text]`. */
export function projection(n: number, text: string, options: ProjectionOptions = {}): Row {
  const required = options.required ?? false;
  const role = options.role ?? 'world-reference';
  const authority = options.authority ?? 'source';
  const purpose = options.purpose === undefined ? 'world' : options.purpose;
  const base = options.view ?? view();
  const timeLabel = options.timeLabel ?? 'current';
  const member = options.offsetKey ?? n + 100;
  const projectionId = role === 'source-passage' ? 'passage-text.v1' : 'markdown.v1';
  return [
    required,
    [uuid(n), scope(), [base, uuid(7), uuid(member)], projectionId, 0, scalars(text), sha(text), grants()],
    role,
    authority,
    purpose,
    timeLabel,
    text,
  ];
}

export function descriptor(id: string, tool: string, guidance: string, revision = 1, digest = h(19)): Row {
  return [id, revision, digest, tool, sha(guidance), guidance];
}
export const CAP_TEXT = 'Read an admitted source.';
export const CREATE_TEXT = 'Prepare a private candidate.';
export function capRead(): Row {
  return descriptor('library.read', 'library_read', CAP_TEXT, 1, h(17));
}
export function capCreate(): Row {
  return descriptor('workbench.create-candidate', 'create_candidate', CREATE_TEXT, 1, h(19));
}
export function capUnknown(): Row {
  return descriptor('billing.charge', 'billing_charge', 'Not a writer tool.', 1, h(18));
}

export const ALLOWLIST = [
  'library.list-shelves',
  'library.browse',
  'library.find',
  'library.read',
  'library.compare',
  'workbench.inspect',
  'workbench.read',
  'workbench.create-scratch',
  'workbench.revise-scratch',
  'workbench.create-candidate',
  'workbench.revise-member',
  'workbench.revise-candidate',
  'workbench.discard',
];

/** One valid descriptor per allowlist ID, tool name derived from the ID. */
export function allowlistDescriptors(guidance = (id: string) => `Guidance for ${id}.`): Row[] {
  return ALLOWLIST.map((id) => descriptor(id, id.replace(/[.-]/g, '_'), guidance(id)));
}

export const OPENING_TEXT = 'Live quietly near the harbor.';
export function openingPurpose(): Row {
  return ['opening-prompt', OPENING_TEXT];
}
export const PRIOR = {
  title: 'At the harbor',
  paragraphs: ['A ferry bell sounds across the water.'],
  label: 'Walk to the market',
  intent: 'Go to the harbor market.',
};
export function continuationPurpose(): Row {
  return [
    'continuation',
    1,
    uuid(31),
    uuid(32),
    uuid(33),
    doc(34),
    PRIOR.title,
    [...PRIOR.paragraphs],
    PRIOR.label,
    PRIOR.intent,
    null,
  ];
}
export function continuationVisible(): Row {
  return ['continuation', PRIOR.title, [...PRIOR.paragraphs], PRIOR.label, PRIOR.intent, null];
}

export const WORLD_TEXT = 'The harbor market closes at sunset.';
export function world(): Row {
  return projection(20, WORLD_TEXT);
}

/** Complete valid PrepareInput (opening prompt, one optional world projection, two descriptors). */
export function openingInput(): Input {
  return {
    scope: scope(),
    reservedSceneId: RESERVED,
    view: view(),
    grants: grants(),
    stageId: STAGE,
    inputDigest: h(99),
    profileRef: doc(13),
    policyRef: doc(14),
    releasePin: releasePin(),
    inventionPolicy: policy(),
    direction: direction(),
    purpose: openingPurpose(),
    orientation: '',
    projections: [world()],
    eligibleDescriptors: [capUnknown(), capRead()],
  };
}

export function continuationInput(): Input {
  return { ...openingInput(), purpose: continuationPurpose(), eligibleDescriptors: [capCreate(), capRead()] };
}

/** Same input with named fields replaced (shallow; callers pass fresh values). */
export function withFields(input: Input, fields: Input): Input {
  return { ...input, ...fields };
}

export function without(input: Input, key: string): Input {
  const copy = { ...input };
  delete copy[key];
  return copy;
}

/** Stress inputs: 16 KiB opening + 4 KiB orientation + eight 2000-byte optional projections. */
export function stressPurpose(): Row {
  return ['opening-prompt', 'x'.repeat(16 * K)];
}
export function stressProjections(required = false): Row[] {
  return Array.from({ length: 8 }, (_, i) => projection(50 + i, 'é'.repeat(1000), { required }));
}
export function stressInput(required = false): Input {
  return withFields(openingInput(), {
    purpose: stressPurpose(),
    orientation: 'x'.repeat(4 * K),
    projections: stressProjections(required),
    eligibleDescriptors: [],
  });
}

/** Direction whose compact JSON is exactly `size` bytes (ASCII padding spread within per-field caps). */
export function directionOfSize(size: number): Row {
  const d = direction();
  let pad = size - Buffer.byteLength(JSON.stringify(d), 'utf8');
  for (const index of [0, 1, 2, 4, 5, 6, 7]) {
    const current = d[index] as string;
    const add = Math.min(pad, 1024 - current.length);
    d[index] = current + 'd'.repeat(add);
    pad -= add;
  }
  if (pad !== 0) throw new Error('fixture direction cannot reach requested size');
  return d;
}

/** Counter helpers: any observed access increments `count`. */
export type Counter = { count: number };

export function counter(): Counter {
  return { count: 0 };
}

export function accessorArray(c: Counter, values: unknown[]): unknown[] {
  const copy = [...values];
  Object.defineProperty(copy, 0, {
    enumerable: true,
    configurable: true,
    get() {
      c.count += 1;
      return values[0];
    },
  });
  return copy;
}

export function trapProxy(c: Counter, target: unknown[]): unknown[] {
  const bump = () => {
    c.count += 1;
  };
  return new Proxy(target, {
    get(t, key, receiver) {
      bump();
      return Reflect.get(t, key, receiver);
    },
    has(t, key) {
      bump();
      return Reflect.has(t, key);
    },
    ownKeys(t) {
      bump();
      return Reflect.ownKeys(t);
    },
    getOwnPropertyDescriptor(t, key) {
      bump();
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    getPrototypeOf(t) {
      bump();
      return Reflect.getPrototypeOf(t);
    },
  });
}

export function toJsonValue(c: Counter): unknown {
  return {
    toJSON() {
      c.count += 1;
      return 'x';
    },
    valueOf() {
      c.count += 1;
      return 1;
    },
  };
}
