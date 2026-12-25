/** Undoes the state's move when another change already has the change identity (ENT-12). */
export class ChangeIdTakenError extends Error {
  override readonly name = 'ChangeIdTakenError';
}
