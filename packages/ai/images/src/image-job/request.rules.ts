import { createHash } from 'node:crypto';
import type {
  ImageRequest,
  PreparedImageJob,
} from './image-generator.types.js';

/** PIX-20, PIX-58 policy. */
const PROMPT_MAX_BYTES = 2000;
const DIMENSION_MIN = 256;
const DIMENSION_MAX = 1024;
const DIMENSION_STEP = 16;
const PIXELS_PER_MEGAPIXEL = 1_000_000;

const ENDPOINT_ID = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/u;
const NAMESPACES = new Set(['workflows', 'comfy']);
const REQUEST_ID = /^[A-Za-z0-9-]{1,128}$/u;

const LINE_FEED = 0x0a;
const DELETE = 0x7f;

/** PIX-34: a control character other than a line feed. */
function hasControl(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if ((code < 0x20 && code !== LINE_FEED) || code === DELETE) {
      return true;
    }
  }
  return false;
}

/** PIX-27: the text with control characters replaced, cut to the prompt bound at a character boundary. */
export function fitPrompt(text: string): string {
  const plain = Array.from(text, (char) =>
    hasControl(char) ? ' ' : char,
  ).join('');
  const bytes = Buffer.from(plain, 'utf8');
  let end = Math.min(bytes.length, PROMPT_MAX_BYTES);
  while (end > 0 && end < bytes.length && ((bytes[end] ?? 0) & 0xc0) === 0x80) {
    end -= 1;
  }
  return bytes.subarray(0, end).toString('utf8');
}

/** PIX-1, PIX-28: the configuration shared by every kind. */
export function checkModelAndPrice(
  model: unknown,
  unitPriceMicrousd: unknown,
): void {
  if (
    typeof model !== 'string' ||
    !ENDPOINT_ID.test(model) ||
    model.split('/').some((segment) => segment === '.' || segment === '..') ||
    // Namespaced endpoints keep their status under a longer path; only plain ids are supported.
    NAMESPACES.has(model.split('/')[0] ?? '')
  ) {
    throw new TypeError('image model is not a fal endpoint id');
  }
  if (
    typeof unitPriceMicrousd !== 'number' ||
    !Number.isSafeInteger(unitPriceMicrousd) ||
    unitPriceMicrousd < 1
  ) {
    throw new TypeError('image unit price is not a positive safe integer');
  }
}

export function isRequestId(value: unknown): value is string {
  return typeof value === 'string' && REQUEST_ID.test(value);
}

/** PIX-12. */
export function checkRequestId(requestId: string): void {
  if (!isRequestId(requestId)) {
    throw new TypeError('request id is malformed');
  }
}

function checkDimension(value: number): void {
  if (
    !Number.isInteger(value) ||
    value < DIMENSION_MIN ||
    value > DIMENSION_MAX ||
    value % DIMENSION_STEP !== 0
  ) {
    throw new RangeError('image dimension is out of bounds');
  }
}

/** PIX-58: a size that no generator makes throws. */
export function checkImageSize(size: {
  readonly width: number;
  readonly height: number;
}): void {
  checkDimension(size.width);
  checkDimension(size.height);
}

/** PIX-3 to PIX-5: one image of exactly the requested size, the same bytes every time. */
export function prepareJob(
  request: ImageRequest,
  unitPriceMicrousd: number,
): PreparedImageJob {
  const { prompt, width, height } = request;
  const size =
    typeof prompt === 'string' ? Buffer.byteLength(prompt, 'utf8') : 0;
  if (size < 1 || size > PROMPT_MAX_BYTES || hasControl(prompt)) {
    throw new RangeError('image prompt is out of bounds');
  }
  checkImageSize({ width, height });
  const body = JSON.stringify({
    prompt,
    image_size: { width, height },
    num_inference_steps: 4,
    num_images: 1,
    enable_safety_checker: true,
    output_format: 'jpeg',
    sync_mode: false,
  });
  const megapixels = Math.ceil((width * height) / PIXELS_PER_MEGAPIXEL);
  return {
    body,
    sha256: createHash('sha256').update(body, 'utf8').digest('hex'),
    quoteMicrousd: BigInt(megapixels) * BigInt(unitPriceMicrousd),
    width,
    height,
  };
}
