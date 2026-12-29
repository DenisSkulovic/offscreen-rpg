/** What the archive calls a passage; passage 0 is the story's setup (LW-41). */
export const passageName = (passage: number) =>
  passage === 0 ? 'Setup' : `Passage ${String(passage)}`;
