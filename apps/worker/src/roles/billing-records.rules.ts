// What the billing role lets into the process's records.

/** The role's own messages that are logged as written (WRK-36). A return is news, not trouble. */
export const BILLING_MESSAGES: ReadonlyMap<string, 'info' | 'error'> = new Map([
  ['database connection error', 'error'],
  ['rabbitmq connection lost', 'error'],
  ['rabbitmq connection restored', 'info'],
  ['rabbitmq message rejected', 'error'],
  ['rabbitmq intake paused', 'error'],
  ['rabbitmq intake resumed', 'info'],
]);
