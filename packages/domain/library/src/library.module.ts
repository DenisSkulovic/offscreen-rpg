import { LibraryChangeService } from './changes/library-change.service.js';
import type { LibraryManaged } from './changes/library-change.types.js';
import { LibraryReadingService } from './reading/library-reading.service.js';
import type { LibraryReading } from './reading/library-reading.types.js';

export interface LibraryServices {
  readonly reading: LibraryReadingService;
  readonly changes: LibraryChangeService;
}

/** Creates the services of Library over Document Collections' operations, once per process. */
export function createLibraryServices({
  reading,
  managed,
}: {
  readonly reading: LibraryReading;
  readonly managed: LibraryManaged;
}): LibraryServices {
  const reads = new LibraryReadingService(reading);
  return { reading: reads, changes: new LibraryChangeService(reads, managed) };
}
