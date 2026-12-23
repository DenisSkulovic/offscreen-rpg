const HOOKS = ['lock', 'admit', 'prompt', 'finish', 'notify'] as const;

/** MEX-30: a composition without a hook fails here, not in the middle of a job (JavaScript callers included). */
export function assertHooks(consumer: object): void {
  for (const hook of HOOKS) {
    if (typeof Reflect.get(consumer, hook) !== 'function') {
      throw new TypeError(`image job: the consumer has no ${hook} hook`);
    }
  }
}

/** MEX-30: as `assertHooks`, for what the job reaches its providers and its images through. */
export function assertSupplied(value: unknown, what: string): void {
  if (typeof value !== 'object' || value === null) {
    throw new TypeError(`image job: there is no ${what}`);
  }
}
