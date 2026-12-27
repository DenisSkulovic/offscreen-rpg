import { LibraryReadingService } from './reading/library-reading.service.js';
import type { LibraryReading } from './reading/library-reading.types.js';

export interface LibraryServices {
  readonly reading: LibraryReadingService;
}

/** Creates the services of Library over Document Collections' reads, once per process. */
export function createLibraryServices(
  reading: LibraryReading,
): LibraryServices {
  return { reading: new LibraryReadingService(reading) };
}
