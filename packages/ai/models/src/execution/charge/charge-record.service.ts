// The supplier's record of one earlier call (CONTRACT, Supplier evidence): one bounded read, taken as
// its cost only when the record is of that call, its model and its host.
import type { GuardedTransportService } from '../transport/guarded-transport.service.js';
import { judgeRecord, unavailable } from './charge-record.rules.js';
import type { ChargedCall, ChargeRecord } from './charge-record.types.js';

/** Bounds of one read (MOD-31). */
const RECORD_BYTES = 64 * 1024;
const REQUEST_MS = 5_000;

const utf8 = new TextDecoder('utf-8', { fatal: true });

export class ChargeRecordService {
  constructor(
    private readonly transport: Pick<
      GuardedTransportService,
      'supplier' | 'readGeneration'
    >,
  ) {}

  /** Whose records these are: the supplier the calls were billed by (MOD-38). */
  get supplier(): GuardedTransportService['supplier'] {
    return this.transport.supplier;
  }

  /** MOD-22, MOD-24: reads the supplier's record of an earlier call once; it never throws. */
  async readCharge(
    call: ChargedCall,
    signal: AbortSignal,
  ): Promise<ChargeRecord> {
    let text: string | undefined;
    try {
      const response = await this.transport.readGeneration(
        call.effectId,
        AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]),
      );
      if (response === undefined) {
        return unavailable('no-provider');
      }
      if (!response.ok) {
        return this.refuseRecord(response);
      }
      text = await this.readBounded(response);
    } catch (error) {
      // The decoder's own error; a failed or aborted read is any other.
      return unavailable(
        error instanceof TypeError &&
          'code' in error &&
          error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA'
          ? 'malformed'
          : 'read-failed',
      );
    }
    return text === undefined
      ? unavailable('too-large')
      : judgeRecord(text, call);
  }

  private refuseRecord(response: Response): ChargeRecord {
    if (response.body !== null) {
      void response.body.cancel().catch(() => undefined);
    }
    return unavailable(`http-${String(response.status)}`);
  }

  /** The response text, or undefined when it is larger than the record bound. */
  private async readBounded(response: Response): Promise<string | undefined> {
    if (response.body === null) {
      return '';
    }
    const parts: Uint8Array[] = [];
    let received = 0;
    for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
      received += chunk.byteLength;
      if (received > RECORD_BYTES) {
        return undefined;
      }
      parts.push(chunk);
    }
    return utf8.decode(Buffer.concat(parts));
  }
}
