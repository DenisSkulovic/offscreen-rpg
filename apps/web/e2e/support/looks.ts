// Writes a look into a published passage, which nothing in the product can do yet: the Storyteller
// is not told of looks. The row's form is Story Play's. The guard that lets a passage's words and
// look change only at an erasure is off for this one transaction of the stack's own database.
import { openDatabase } from './workspace';

export interface Scene {
  readonly base: string;
  readonly second: string;
  readonly light: string;
  readonly direction: 'above' | 'below' | 'left' | 'right' | 'around';
  readonly spread: 'soft' | 'focused';
  readonly haze: 'none' | 'faint' | 'dense';
  readonly texture: 'smooth' | 'grainy' | 'rough' | 'organic';
}

export interface Style {
  readonly tone: string;
  readonly glow: boolean;
  readonly symbol: string;
}

export interface Look {
  readonly scene: Scene;
  /** By the option's place; an option without one stays plain. */
  readonly styles?: readonly Style[];
}

const literal = (value: unknown) =>
  `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;

export async function writeLook(
  migratorUrl: string,
  storyId: string,
  passage: number,
  { scene, styles = [] }: Look,
): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(storyId)) {
    throw new Error(`E2E harness: not a story id: ${storyId}`);
  }
  // `jsonb_set` creates a missing style, and leaves a place that has no option alone.
  const options = styles.reduce(
    (built, style, place) =>
      `jsonb_set(${built}, '{${String(place)},style}', ${literal(style)})`,
    'options',
  );
  const database = await openDatabase(migratorUrl);
  try {
    await database.db.execute(`
      begin;
      alter table story_passage disable trigger story_passage_guard_words;
      update story_passage
        set scene = ${literal({ format: 1, ...scene })}, options = ${options}
        where story_id = '${storyId}' and number = ${String(passage)};
      alter table story_passage enable trigger story_passage_guard_words;
      commit;
    `);
  } finally {
    await database.close();
  }
}
