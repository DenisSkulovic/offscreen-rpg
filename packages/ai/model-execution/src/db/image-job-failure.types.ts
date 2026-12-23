/** MEX-45: why a job ended without an image; the closed set, which the table's check repeats. */
export const IMAGE_JOB_FAILURES = [
  'no_generator',
  'not_reserved',
  'not_authorized',
  'gone',
  'stopped',
  'no_attempt',
  'submission_unknown',
  'not_sent',
  'prompt_unavailable',
  'deadline',
  'job_lost',
  'no_job',
  'provider_failed',
  'result_expired',
  'result_unavailable',
  'image_flagged',
  'image_invalid',
  'image_refused',
  'image_expired',
  'image_unavailable',
  'stored_image_differs',
  'delivery_blocked',
  'not_settled',
] as const;

export type ImageJobFailure = (typeof IMAGE_JOB_FAILURES)[number];
