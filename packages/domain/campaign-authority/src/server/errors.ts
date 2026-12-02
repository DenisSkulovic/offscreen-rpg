/** Closed internal failure codes. Never carries caller data or raw driver text. */
export type CampaignAuthorityFailureCode = 'corrupt-retained' | 'refused-shape' | 'over-cap' | 'unsafe-input';

const MESSAGES: Readonly<Record<CampaignAuthorityFailureCode, string>> = {
  'corrupt-retained': 'campaign authority retained record is unavailable',
  'refused-shape': 'campaign authority input shape refused',
  'over-cap': 'campaign authority input exceeds its bound',
  'unsafe-input': 'campaign authority input is not safe data',
};

/** Internal typed refusal; the message is a fixed redacted constant per code. */
export class CampaignAuthorityFailure extends Error {
  readonly code: CampaignAuthorityFailureCode;

  constructor(code: CampaignAuthorityFailureCode) {
    super(MESSAGES[code]);
    this.name = 'CampaignAuthorityFailure';
    this.code = code;
  }
}

export function fail(code: CampaignAuthorityFailureCode): never {
  throw new CampaignAuthorityFailure(code);
}
