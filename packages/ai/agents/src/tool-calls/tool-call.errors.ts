/** The scope of a call was erased, so its result has no place to be stored in (AGT-173). */
export class ErasedScope extends Error {
  constructor(scopeId: string) {
    super(`scope ${scopeId} is erased`);
    this.name = 'ErasedScope';
  }
}
