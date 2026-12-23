export const DATABASE = Symbol('DATABASE');

export const ON_SHUTDOWN = Symbol('ON_SHUTDOWN');

/** `LocalAdmin` in the local development entry, otherwise undefined. */
export const LOCAL_ADMIN = Symbol('LOCAL_ADMIN');

/** The process's one Redis client; undefined without `REDIS_URL`. */
export const PROCESS_REDIS = Symbol('PROCESS_REDIS');
