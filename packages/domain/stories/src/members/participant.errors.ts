/** Thrown when the current member row does not grant the capability. */
export class AuthorityDenied extends Error {
  constructor() {
    super('authority denied');
    this.name = 'AuthorityDenied';
  }
}
