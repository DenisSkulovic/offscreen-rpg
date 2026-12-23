/** A transaction that did not commit is rerun by the Activity's retry or by recovery. */
export class ImageJobUnacknowledged extends Error {
  constructor(what: string) {
    super(`image job: ${what} was not acknowledged`);
    this.name = 'ImageJobUnacknowledged';
  }
}
