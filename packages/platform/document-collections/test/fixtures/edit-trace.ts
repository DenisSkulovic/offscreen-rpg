// Seeded edit trace for the WVW-10 storage case (STOR-INV-1 H1: a frequently edited supporting
// notes document). Generated at test time; never committed as data. Same seed, same bytes.
//
// Text is paragraphs of pseudo-words drawn from a seeded 20,000-word syllable vocabulary and no
// paragraph is ever reused. The edit mix and size band are the lab's H1 history
// (work/archive/2026-12/other/2026-12-10--domain-capabilities/document-collections/prototypes/storage-lab/gen.mjs): 1,000 revisions growing from
// 20 KiB, capped near 160 KiB.

import { must } from './must.js';

export const TRACE_SEED = 20261206;
export const TRACE_REVISIONS = 1000;
export const TRACE_START_BYTES = 20_000;
export const TRACE_MAX_BYTES = 160_000;
export const VOCABULARY_SIZE = 20_000;

export type TraceOperation =
  | 'initial'
  | 'small'
  | 'append'
  | 'insertNearStart'
  | 'scattered'
  | 'rewrite'
  | 'move'
  | 'deleteSection';

export interface TraceRevision {
  readonly rev: number;
  readonly op: TraceOperation;
  readonly text: string;
}

/** Edit mix of the lab H1 history, in percent. */
export const EDIT_MIX: readonly (readonly [
  Exclude<TraceOperation, 'initial'>,
  number,
])[] = [
  ['small', 35],
  ['append', 25],
  ['insertNearStart', 10],
  ['scattered', 15],
  ['rewrite', 7],
  ['move', 3],
  ['deleteSection', 5],
];

const CONSONANTS = 'bcdfghjklmnprstvwz';
const VOWELS = 'aeiou';

/** Deterministic PRNG (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Yields the trace one revision at a time; callers keep only what they need. */
export function* editTrace(
  revisions = TRACE_REVISIONS,
): Generator<TraceRevision, void, undefined> {
  const rnd = mulberry32(TRACE_SEED);
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const pick = <T>(items: readonly T[]): T => {
    const index = Math.floor(rnd() * items.length);
    for (const [i, item] of items.entries()) {
      if (i === index) {
        return item;
      }
    }
    throw new Error('pick from an empty list');
  };

  const syllables = Array.from(CONSONANTS).flatMap((c) =>
    Array.from(VOWELS).map((v) => c + v),
  );
  const vocabulary: string[] = [];
  const seenWords = new Set<string>();
  while (vocabulary.length < VOCABULARY_SIZE) {
    let word = '';
    for (let n = ri(2, 4); n > 0; n -= 1) {
      word += pick(syllables);
    }
    if (!seenWords.has(word)) {
      seenWords.add(word);
      vocabulary.push(word);
    }
  }

  const usedParagraphs = new Set<string>();
  const fresh = (): string => {
    for (;;) {
      const words: string[] = [];
      for (let n = ri(8, 60); n > 0; n -= 1) {
        words.push(pick(vocabulary));
      }
      const paragraph = `${words.join(' ')}.`;
      if (!usedParagraphs.has(paragraph)) {
        usedParagraphs.add(paragraph);
        return paragraph;
      }
    }
  };
  const freshSpan = (length: number): string => {
    let span = '';
    while (span.length < length) {
      span += (span ? ' ' : '') + fresh();
    }
    const from = ri(0, Math.max(0, span.length - length));
    return span.slice(from, from + length);
  };

  const paragraphs: string[] = [];
  for (let bytes = 0; bytes < TRACE_START_BYTES;) {
    const paragraph = fresh();
    paragraphs.push(paragraph);
    bytes += paragraph.length + 2;
  }

  const small = () => {
    const i = ri(0, paragraphs.length - 1);
    const p = must(paragraphs[i], 'paragraph');
    const len = ri(20, Math.min(200, Math.max(20, p.length)));
    const at = ri(0, Math.max(0, p.length - len));
    paragraphs[i] = p.slice(0, at) + freshSpan(ri(10, 220)) + p.slice(at + len);
  };
  const operations: Record<Exclude<TraceOperation, 'initial'>, () => void> = {
    small,
    append: () => {
      for (let k = ri(1, 3); k > 0; k -= 1) {
        paragraphs.push(fresh());
      }
    },
    insertNearStart: () => {
      paragraphs.splice(ri(0, Math.min(3, paragraphs.length)), 0, fresh());
    },
    scattered: () => {
      for (let k = ri(3, 10); k > 0; k -= 1) {
        small();
      }
    },
    rewrite: () => {
      if (paragraphs.length > 400) {
        const len = ri(20, 120);
        const from = ri(0, paragraphs.length - len);
        for (let i = from; i < from + len; i += 1) {
          paragraphs[i] = fresh();
        }
        return;
      }
      const fraction = 0.3 + rnd() * 0.3;
      for (let i = 0; i < paragraphs.length; i += 1) {
        if (rnd() < fraction) {
          paragraphs[i] = fresh();
        }
      }
    },
    move: () => {
      if (paragraphs.length < 6) {
        return;
      }
      const len = ri(2, Math.max(2, Math.floor(paragraphs.length / 8)));
      const from = ri(0, paragraphs.length - len);
      const section = paragraphs.splice(from, len);
      paragraphs.splice(ri(0, paragraphs.length), 0, ...section);
    },
    deleteSection: () => {
      if (paragraphs.length > 6) {
        paragraphs.splice(ri(0, paragraphs.length - 3), ri(1, 3));
      }
    },
  };
  const mixTotal = EDIT_MIX.reduce((sum, [, weight]) => sum + weight, 0);
  const chooseOperation = (): Exclude<TraceOperation, 'initial'> => {
    let r = rnd() * mixTotal;
    for (const [name, weight] of EDIT_MIX) {
      r -= weight;
      if (r < 0) {
        return name;
      }
    }
    return must(EDIT_MIX[0], 'edit mix')[0];
  };

  yield { rev: 0, op: 'initial', text: paragraphs.join('\n\n') };
  for (let rev = 1; rev < revisions; rev += 1) {
    let op = chooseOperation();
    const size = paragraphs.reduce((sum, p) => sum + p.length + 2, 0);
    if (
      size > TRACE_MAX_BYTES &&
      (op === 'append' || op === 'insertNearStart')
    ) {
      op = 'deleteSection';
    }
    operations[op]();
    yield { rev, op, text: paragraphs.join('\n\n') };
  }
}
