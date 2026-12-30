// Stores a picture that a published passage offers: the scripted Storyteller offers none yet. The
// row's form is Illustrations'.
import { openDatabase } from './workspace';

export async function writeOffer(
  migratorUrl: string,
  storyId: string,
  passage: number,
  title: string,
): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(storyId) || !/^[\w ]+$/.test(title)) {
    throw new Error(`E2E harness: not a story id or a plain title: ${storyId}`);
  }
  const database = await openDatabase(migratorUrl);
  try {
    await database.db.execute(`
      insert into story_illustration_offer
        (story_id, passage_number, number, place, shape, title, description, prompt)
      values ('${storyId}', ${String(passage)}, 1, 1, 'portrait', '${title}', '${title}', '${title}');
    `);
  } finally {
    await database.close();
  }
}
