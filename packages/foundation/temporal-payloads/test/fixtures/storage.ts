import type {
  ObjectStorageError,
  ObjectStorage,
} from '@offscreen/object-storage';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';

/** The object storage fake, recording each call and able to be made to fail. */
export function recordingStorage() {
  const memory = new MemoryObjectStorage();
  const calls = {
    puts: 0,
    keys: [] as string[],
    contentTypes: [] as string[],
    readLimits: [] as number[],
  };
  const fault: {
    put?: ObjectStorageError;
    get?: ObjectStorageError;
    alreadyExists?: boolean;
  } = {};
  const storage: ObjectStorage = {
    putIfAbsent: async (key, bytes, contentType) => {
      calls.puts += 1;
      if (fault.put) {
        throw fault.put;
      }
      const result = await memory.putIfAbsent(key, bytes, contentType);
      calls.keys.push(key);
      calls.contentTypes.push(contentType);
      // Another writer got there first with the same bytes.
      return fault.alreadyExists === true ? 'already-exists' : result;
    },
    delete: (key) => memory.delete(key),
    get: async (key, maxBytes) => {
      calls.readLimits.push(maxBytes);
      if (fault.get) {
        throw fault.get;
      }
      return await memory.get(key, maxBytes);
    },
  };
  /** Puts other bytes under a key, or the first bytes if none are there. */
  const overwrite = async (key: string, bytes: Uint8Array) => {
    await memory.delete(key);
    await memory.putIfAbsent(key, bytes, 'application/octet-stream');
  };
  return { storage, memory, calls, fault, overwrite };
}
