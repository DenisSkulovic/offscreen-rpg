/** What one call may still write, and the objects that hold the value being read. */
interface Room {
  /** How many of these characters may still be written. */
  readonly takeText: (wanted: number) => number;
  /** Whether one more value may be written. */
  readonly takeValue: () => boolean;
  readonly holders: Set<object>;
}

/**
 * The bounds of one log call (OBS-66). The text is chosen for the two ways out: escaped, at most
 * six bytes a character, a line stays within the 64 KiB of stdout; as UTF-8, at most three, a full
 * export batch stays within the 4 MiB that the Collector receives in one message.
 * This holds for the fields of a call: those of a child logger have a room of their own.
 */
const MAX_RECORD_CHARS = 8192;
const MAX_TEXT_CHARS = 4096;
/** Of the record's characters, those kept for short texts, and what counts as one (OBS-67). */
const SHORT_ROOM_CHARS = 2048;
const SHORT_TEXT_CHARS = 64;
const MAX_VALUES = 128;
const MAX_DEPTH = 5;

/** A child logger's fields that pino-http's serializers read themselves. */
const SERIALIZED_FIELDS: ReadonlySet<string> = new Set(['req', 'res']);
const NO_FIELDS: ReadonlySet<string> = new Set();

const CUT = '[cut]';
const UNREADABLE = '[unreadable]';
const UNWRITABLE = '[unwritable]';

const CLASS_NAME = /^[A-Za-z_$][\w$]{0,63}$/;
const CODE = /^[\w.-]{1,64}$/;

/**
 * The arguments of a log call as plain data that can always be written. The message and its values
 * take their room first, so that a long field never takes the message.
 */
export function toWritableArguments(args: readonly unknown[]): unknown[] {
  const room = openRoom();
  const [first, ...rest] = args;
  if (typeof first !== 'object' || first === null) {
    return args.map((value) => toWritableArgument(value, room));
  }
  const message = rest.map((value) => toWritableArgument(value, room));
  // An object stays an object: a mark in its place would pass for the message.
  return [
    isError(first)
      ? { err: toWritable(first, room, 0) }
      : toFields(first, room),
    ...message,
  ];
}

/** The fields that a child logger adds to each of its records, read as those of a log call. */
export function toWritableFields(fields: object): object {
  try {
    return readEntries(fields, openRoom(), 0, SERIALIZED_FIELDS);
  } catch {
    return { fields: UNREADABLE };
  }
}

function openRoom(): Room {
  let chars = MAX_RECORD_CHARS;
  let values = MAX_VALUES;
  return {
    takeText(wanted) {
      // A long text leaves the room of the short ones (OBS-67).
      const kept = wanted <= SHORT_TEXT_CHARS ? 0 : SHORT_ROOM_CHARS;
      const length = Math.max(
        0,
        Math.min(wanted, MAX_TEXT_CHARS, chars - kept),
      );
      chars -= length;
      return length;
    },
    takeValue() {
      values -= 1;
      return values >= 0;
    },
    holders: new Set(),
  };
}

function toFields(fields: object, room: Room): object {
  const written = toWritable(fields, room, 0);
  return typeof written === 'object' && written !== null
    ? written
    : { fields: written };
}

/** An absent argument stays absent: Pino tells a missing message from a written one. */
function toWritableArgument(value: unknown, room: Room): unknown {
  if (value === undefined) {
    return undefined;
  }
  const written = toWritable(value, room, 0);
  return written === undefined ? UNWRITABLE : written;
}

/** One value as JSON data, or `undefined` for what JSON leaves out. */
function toWritable(value: unknown, room: Room, depth: number): unknown {
  switch (typeof value) {
    case 'string':
      return cutText(value, room);
    case 'bigint':
      return cutText(value.toString(), room);
    case 'symbol':
      return UNWRITABLE;
    case 'function':
      return undefined;
    case 'object':
      return value === null ? null : readObject(value, room, depth);
    case 'boolean':
    case 'number':
    case 'undefined':
      return value;
  }
}

/** Reading an object runs its own code, which may throw. */
function readObject(value: object, room: Room, depth: number): unknown {
  try {
    if (isError(value)) {
      return summarizeError(value);
    }
    if (room.holders.has(value)) {
      return '[circular]';
    }
    if (depth >= MAX_DEPTH) {
      return CUT;
    }
    room.holders.add(value);
    try {
      return readContent(value, room, depth);
    } finally {
      room.holders.delete(value);
    }
  } catch {
    return UNREADABLE;
  }
}

function readContent(value: object, room: Room, depth: number): unknown {
  const toJson: unknown = Reflect.get(value, 'toJSON');
  const json: unknown =
    typeof toJson === 'function' ? Reflect.apply(toJson, value, []) : value;
  if (json !== value) {
    return toWritable(json, room, depth + 1);
  }
  return Array.isArray(value)
    ? readItems(value, room, depth)
    : readEntries(value, room, depth, NO_FIELDS);
}

function readItems(
  items: readonly unknown[],
  room: Room,
  depth: number,
): unknown[] {
  const written: unknown[] = [];
  for (let index = 0; index < items.length; index += 1) {
    if (!room.takeValue()) {
      written.push(CUT);
      break;
    }
    written.push(toWritable(readProperty(items, index), room, depth + 1));
  }
  return written;
}

/** `raw` names the fields that are handed on as they are, unless they are errors or plain values. */
function readEntries(
  value: object,
  room: Room,
  depth: number,
  raw: ReadonlySet<string>,
): object {
  const written: [string, unknown][] = [];
  for (const key of Object.keys(value)) {
    if (!room.takeValue()) {
      written.push([CUT, true]);
      break;
    }
    const name = cutText(key, room);
    const field = readProperty(value, key);
    written.push([
      name,
      raw.has(key) && isHandedOn(field)
        ? field
        : toWritable(field, room, depth + 1),
    ]);
  }
  // Not an assignment by key: a field may be named `__proto__`.
  return Object.fromEntries(written);
}

/** A serializer reads an object; an error or a plain value is converted as any other. */
function isHandedOn(field: unknown): boolean {
  return typeof field === 'object' && !isError(field);
}

/** One field that cannot be read costs that field only. */
function readProperty(holder: object, key: string | number): unknown {
  try {
    return Reflect.get(holder, key);
  } catch {
    return UNREADABLE;
  }
}

function cutText(text: string, room: Room): string {
  const length = room.takeText(text.length);
  return length < text.length ? `${text.slice(0, length)}${CUT}` : text;
}

function isError(value: unknown): value is object {
  try {
    // The second reads an error of another realm, which `instanceof` does not know.
    return (
      value instanceof Error ||
      Object.prototype.toString.call(value) === '[object Error]'
    );
  } catch {
    return false;
  }
}

/** The class and the code, and no other word of the error (OBS-61). */
function summarizeError(error: object): object {
  const prototype: unknown = Object.getPrototypeOf(error);
  const constructor: unknown =
    typeof prototype === 'object' && prototype !== null
      ? Reflect.get(prototype, 'constructor')
      : undefined;
  const name: unknown =
    typeof constructor === 'function' ? constructor.name : undefined;
  const code = readProperty(error, 'code');
  return {
    errorClass:
      typeof name === 'string' && CLASS_NAME.test(name) ? name : 'Error',
    ...((typeof code === 'number' ||
      (typeof code === 'string' && code !== UNREADABLE && CODE.test(code))) && {
      code,
    }),
  };
}
