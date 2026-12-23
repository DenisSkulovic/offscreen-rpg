import { DEFAULT_ADMISSION } from './encoding/frame.types.js';
import { TextEncodingService } from './encoding/text-encoding.service.js';

/** The permits bound the memory of the whole process, so it has one encoding service. */
const processEncoding = new TextEncodingService(DEFAULT_ADMISSION);

export function createTextEncoding(): TextEncodingService {
  return processEncoding;
}
