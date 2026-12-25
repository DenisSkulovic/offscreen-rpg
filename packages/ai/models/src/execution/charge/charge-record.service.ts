import type { GuardedTransportClient } from '../transport/guarded-transport.client.js';
import { judgeRecord } from './charge-record.rules.js';
import type { ChargedCall, ChargeRecord } from './charge-record.types.js';

/** Bounds of one read (MOD-31, MOD-81). */
const RECORD_BYTES = 64 * 1024;
const REQUEST_MS = 5000;

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Reads what the supplier recorded an earlier call cost (MOD-22, MOD-24). */
export class ChargeRecordService {
  constructor(
    private readonly transport: Pick<
      GuardedTransportClient,
      'supplier' | 'findGeneration'
    >,
  ) {}

  /** Whose records these are: the supplier the calls were billed by (MOD-38). */
  get supplier(): GuardedTransportClient['supplier'] {
    return this.transport.supplier;
  }

  /** Reads the supplier's record of an earlier call once; it never throws (MOD-24, MOD-75). */
  async resolveCharge(
    call: ChargedCall,
    signal: AbortSignal,
  ): Promise<ChargeRecord> {
    let text: string | undefined;
    try {
      const response = await this.transport.findGeneration(
        call.effectId,
        AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]),
      );
      if (response === undefined) {
        return { kind: 'unavailable', code: 'no_provider' };
      }
      if (!response.ok) {
        return this.refuseRecord(response);
      }
      text = await this.readBounded(response);
    } catch (error) {
      return {
        kind: 'unavailable',
        code: this.isDecodingError(error) ? 'malformed' : 'read_failed',
      };
    }
    return text === undefined
      ? { kind: 'unavailable', code: 'too_large' }
      : judgeRecord(text, call);
  }

  private refuseRecord(response: Response): ChargeRecord {
    if (response.body !== null) {
      // The answer is decided: how the unread body ends changes nothing.
      response.body.cancel().catch(() => {
        void 0;
      });
    }
    return {
      kind: 'unavailable',
      code: 'http_error',
      status: response.status,
    };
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

  /** Text that is no UTF-8, as against a read that failed or was stopped (MOD-135, MOD-136). */
  private isDecodingError(error: unknown): boolean {
    return (
      error instanceof TypeError &&
      'code' in error &&
      error.code === 'ERR_ENCODING_INVALID_ENCODED_DATA'
    );
  }
}
