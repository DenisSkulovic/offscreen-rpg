/** Thrown to undo a publication whose operation another end has already closed. */
export class PublicationCancelled extends Error {
  constructor() {
    super('the operation was closed as failed');
    this.name = 'PublicationCancelled';
  }
}
