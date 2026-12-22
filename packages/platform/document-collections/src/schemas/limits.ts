/** DC-86: the limits of one document's path and title; browser-safe, so consumers can state them. */
export const DOCUMENT_LIMITS = {
  pathUnits: 320,
  pathBytes: 1024,
  pathSegments: 16,
  titleCharacters: 200,
} as const;
