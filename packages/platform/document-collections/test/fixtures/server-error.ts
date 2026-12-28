/** A failure as the server reports it: an error with its SQLSTATE and the server's severity. */
export function makeServerError(message: string, code: string): Error {
  return Object.assign(new Error(message), { code, severity: 'ERROR' });
}
