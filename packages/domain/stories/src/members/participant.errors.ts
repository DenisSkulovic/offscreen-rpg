/** Thrown when the current member row does not grant the capability. */
export class AuthorityDenied extends Error {
  constructor() {
    super('authority denied');
    this.name = 'AuthorityDenied';
    // STY-59: marks a denial for a package that does not import this one.
    Object.defineProperty(this, Symbol.for('offscreen.authority-denied'), {
      value: true,
    });
  }
}
