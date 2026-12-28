import type { Request, Response } from 'express';
import { stub } from './stub.js';

/** What a middleware, filter or renderer did to the response. */
export interface Answer {
  status?: number;
  type?: string;
  headers: Record<string, unknown>;
  body?: unknown;
  location?: string;
  ended?: true;
}

/** A response without a socket, which records what is written to it. */
export function recordingResponse(
  headersSent = false,
  headers: Record<string, unknown> = {},
): { response: Response; answer: Answer } {
  const answer: Answer = { headers };
  const response: Response = stub<Response>({
    headersSent,
    setHeader(name: string, value: unknown) {
      answer.headers[name] = value;
      return response;
    },
    hasHeader: (name: string) => name in answer.headers,
    status(status: number) {
      answer.status = status;
      return response;
    },
    type(type: string) {
      answer.type = type;
      return response;
    },
    send(body: unknown) {
      answer.body = JSON.parse(String(body));
      return response;
    },
    redirect(statusOrAddress: number | string, address?: string) {
      answer.status = Number(statusOrAddress);
      if (address !== undefined) {
        answer.location = address;
      }
    },
    end() {
      answer.ended = true;
      return response;
    },
  });
  return { response, answer };
}

/** A request with only what its case gives it; `id` and `method` are absent unless given. */
export const incoming = (parts: Partial<Request>): Request =>
  stub<Request>(Object.assign({ id: undefined, method: undefined }, parts));
