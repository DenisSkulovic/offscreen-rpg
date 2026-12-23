// The operations of a package behind a controller: each records its call and gives the case's reply.

/** Whatever the case set is what the operation answered: the controller only passes it on. */
const given = (value: unknown): value is never => value !== undefined;

export function operations() {
  const calls: unknown[][] = [];
  const reply: { value: unknown } = { value: { answer: true } };
  const answered = (name: string, args: unknown[]): never => {
    calls.push([name, ...args]);
    const { value } = reply;
    if (!given(value)) {
      throw new Error(`no reply was set for ${name}`);
    }
    return value;
  };
  return {
    calls,
    reply,
    /** An operation that answers later. */
    later:
      (name: string) =>
      (...args: unknown[]): Promise<never> =>
        Promise.resolve(answered(name, args)),
    /** An operation that answers at once. */
    now:
      (name: string) =>
      (...args: unknown[]): never =>
        answered(name, args),
  };
}
