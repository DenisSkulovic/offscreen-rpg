export const DATABASE = Symbol('DATABASE');

/** The process Pino logger; undefined in tests that need no logging. */
export const LOGGER = Symbol('LOGGER');

export const ON_SHUTDOWN = Symbol('ON_SHUTDOWN');

/** `LocalAdmin` in the local development entry, otherwise undefined. */
export const LOCAL_ADMIN = Symbol('LOCAL_ADMIN');
