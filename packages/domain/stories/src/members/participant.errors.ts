/** Thrown when the current member row does not grant the capability. */
export class AuthorityDenied extends Error {
  constructor() {
    super('authority denied');
    this.name = 'AuthorityDenied';
    // Agents recognizes a denial by this marker without importing a domain package.
    Object.defineProperty(this, Symbol.for('offscreen.authority-denied'), {
      value: true,
    });
  }
}
