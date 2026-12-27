/** A `beforeEdition` cursor, when given, is a positive edition number. */
export function isHistoryCursor(beforeEdition: number | undefined): boolean {
  return (
    beforeEdition === undefined ||
    (Number.isInteger(beforeEdition) && beforeEdition >= 1)
  );
}
