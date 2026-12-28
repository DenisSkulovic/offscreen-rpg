/**
 * DC-84, DC-86: the limits of one document's path, title and written body; browser-safe, so
 * consumers can state them.
 */
export const DOCUMENT_LIMITS = {
  pathUnits: 320,
  pathBytes: 1024,
  pathSegments: 16,
  titleCharacters: 200,
  /** UTF-8. Small enough that a browser reads the answer however JSON writes the text (WH-22). */
  bodyBytes: 512 * 1024,
} as const;
