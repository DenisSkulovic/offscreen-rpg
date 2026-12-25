import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

import { body } from './body.js';
import { failure } from './failure.js';

export interface SendOptions {
  readonly abortSignal: AbortSignal;
}

export type Send = (command: object, options: SendOptions) => unknown;

export type SentCommand =
  PutObjectCommand | GetObjectCommand | DeleteObjectCommand;

export interface StoredObject {
  readonly body: Buffer;
  readonly contentType: string | undefined;
}

/** A real SDK client whose `send` is the given function, and every command it was sent. */
export function clientOf(send: Send): {
  readonly client: S3Client;
  readonly sent: SentCommand[];
} {
  const client = new S3Client({ region: 'us-east-1' });
  const sent: SentCommand[] = [];
  Object.defineProperty(client, 'send', {
    value: async (command: SentCommand, options: SendOptions) => {
      sent.push(command);
      return await send(command, options);
    },
  });
  return { client, sent };
}

/** An in-memory conditional-create store that answers as S3 does at the SDK's `send`. */
export function memoryStore(): {
  readonly objects: Map<string, StoredObject>;
  readonly send: Send;
} {
  const objects = new Map<string, StoredObject>();
  function put({ input }: PutObjectCommand): object {
    if (input.IfNoneMatch !== '*' || !(input.Body instanceof Uint8Array)) {
      throw new Error('unexpected put');
    }
    if (objects.has(String(input.Key))) {
      throw failure('PreconditionFailed', 412);
    }
    objects.set(String(input.Key), {
      body: Buffer.from(input.Body),
      contentType: input.ContentType,
    });
    return {};
  }
  function get({ input }: GetObjectCommand): object {
    const stored = objects.get(String(input.Key));
    if (stored === undefined) {
      throw failure('NoSuchKey', 404);
    }
    return {
      Body: body(stored.body, {}, 2),
      ContentLength: stored.body.length,
    };
  }
  function send(command: object): object {
    if (command instanceof PutObjectCommand) {
      return put(command);
    }
    if (command instanceof GetObjectCommand) {
      return get(command);
    }
    if (command instanceof DeleteObjectCommand) {
      objects.delete(String(command.input.Key));
      return {};
    }
    throw new Error('unexpected command');
  }
  return { objects, send };
}

/** A store whose every request fails with `thrown`. */
export function throwing(thrown: unknown): Send {
  return () => {
    throw thrown;
  };
}

/** A store that commits a put and then loses the acknowledgement. */
export function losingPutAcknowledgements(send: Send): Send {
  return (command, options) => {
    const answer = send(command, options);
    if (command instanceof PutObjectCommand) {
      throw new Error('connection reset');
    }
    return answer;
  };
}

/** A store that answers, after the caller aborted while the request was on its way. */
export function abortingThen(controller: AbortController, answer: Send): Send {
  return (command, options) => {
    controller.abort();
    return answer(command, options);
  };
}

/** A store that keeps each request's signal and answers, with a failure, when told to. */
export function heldStore(): {
  readonly send: Send;
  readonly signals: AbortSignal[];
  readonly release: () => void;
} {
  const signals: AbortSignal[] = [];
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    signals,
    release: () => {
      release();
    },
    send: async (_command, { abortSignal }) => {
      signals.push(abortSignal);
      await gate;
      throw new Error('the request ended');
    },
  };
}
