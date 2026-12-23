export const DATABASE = Symbol('DATABASE');

/** `LocalAdmin` in the local development entry, otherwise undefined. */
export const LOCAL_ADMIN = Symbol('LOCAL_ADMIN');

/** The process's one Redis client; undefined without `REDIS_URL`. */
export const PROCESS_REDIS = Symbol('PROCESS_REDIS');
