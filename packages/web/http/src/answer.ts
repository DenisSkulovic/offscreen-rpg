/** What an answer that arrived whole means: the accepted body, or the error it is reported as. */

import { ApiError } from './api-error';

export interface JsonParser<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

/** The fields the transport needs from a problem document; the caller's schema may validate more. */
export interface ProblemDocument {
  status: number;
  code: string;
}

export interface Expectation<T> {
  /** Exact acknowledgement status. */
  status: number;
  schema: JsonParser<T>;
  problemSchema: JsonParser<ProblemDocument>;
}

export function readAnswer<T>(
  status: number,
  text: string,
  expected: Expectation<T>,
): T {
  let payload: unknown;
  try {
    payload = text === '' ? undefined : JSON.parse(text);
  } catch {
    if (status === expected.status) {
      throw new ApiError(status, 'malformed_response');
    }
    throw new ApiError(status, 'invalid_problem');
  }
  if (status === expected.status) {
    const parsed = expected.schema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiError(status, 'malformed_response');
    }
    return parsed.data;
  }
  if (status >= 200 && status < 300) {
    throw new ApiError(status, 'unexpected_status');
  }
  const problem = expected.problemSchema.safeParse(payload);
  if (!problem.success || problem.data.status !== status) {
    throw new ApiError(status, 'invalid_problem');
  }
  throw new ApiError(status, problem.data.code, { ...problem.data });
}
