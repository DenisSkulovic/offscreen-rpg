/** Where objects are stored. Credentials are not part of it: the SDK's default provider chain supplies them. */
export interface ObjectStorageConfig {
  readonly bucket: string;
  readonly region: string;
  readonly endpoint?: string;
  readonly prefix?: string;
  readonly forcePathStyle: boolean;
}

/** Reads the setting from the `OBJECT_STORAGE_*` variables; throws naming the setting, never its value. */
export function readObjectStorageConfig(
  env: Record<string, string | undefined>,
): ObjectStorageConfig {
  const bucket = required(env, 'OBJECT_STORAGE_BUCKET');
  const region = required(env, 'OBJECT_STORAGE_REGION');
  const endpoint = env.OBJECT_STORAGE_ENDPOINT;
  if (endpoint !== undefined && !isHttpUrl(endpoint)) {
    throw invalid('OBJECT_STORAGE_ENDPOINT');
  }
  const pathStyle = env.OBJECT_STORAGE_FORCE_PATH_STYLE ?? 'false';
  if (pathStyle !== 'true' && pathStyle !== 'false') {
    throw invalid('OBJECT_STORAGE_FORCE_PATH_STYLE');
  }
  const prefix = env.OBJECT_STORAGE_PREFIX;
  return {
    bucket,
    region,
    ...(endpoint !== undefined && { endpoint }),
    ...(prefix !== undefined && { prefix }),
    forcePathStyle: pathStyle === 'true',
  };
}

function required(
  env: Record<string, string | undefined>,
  name: string,
): string {
  const value = env[name];
  if (value === undefined || value === '') {
    throw invalid(name);
  }
  return value;
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function invalid(name: string): Error {
  return new Error(`Object storage setting ${name} is missing or invalid`);
}
