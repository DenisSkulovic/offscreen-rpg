/** A body met a payer whose row its transaction does not hold: the caller named somebody else (USG-303). */
export class PayerNotHeld extends Error {
  constructor(readonly accountId: string) {
    super(`the finance transaction holds no row of ${accountId}`);
  }
}
