// Writes the `operation` records of the workstation monitor (REQUIREMENTS.md, Records): one record
// a file, which the monitor's report joins to what the machine did at that time. Monitoring never
// fails the operation it describes, and no secret-like name is written.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

const MAX_RECORD_BYTES = 4096;
/** The writer's name in the record format, which export.py admits; it is not a path. */
const RECORD_SOURCE = 'operation-event.mjs';
const SECRET =
  /(?:password|passwd|secret|token|api[_-]?key|bearer|authorization|credential|private[_-]?key|BEGIN\s+(?:RSA|OPENSSH)\s+PRIVATE)/i;
const LABEL = /^[a-z][a-z0-9._-]{0,63}$/i;
const OPERATION_ID = /^[0-9a-f-]{36}$/i;

export type OperationEventKind =
  'start' | 'end' | 'phase-start' | 'phase-end' | 'failure' | 'rollback';
export type OperationResult =
  | 'success'
  | 'failure'
  | 'refused'
  | 'cancelled'
  | 'timeout'
  | 'unknown'
  | 'rollback';

interface GitIdentity {
  readonly head: string;
  readonly branch: string;
}

/** What a writer uses instead of this machine's own; tests state all of it. */
export interface OperationWriterOptions {
  readonly disabled?: boolean;
  readonly stateRoot?: string;
  readonly repoRoot?: string;
  readonly installationId?: string;
  readonly bootId?: string;
  readonly process?: { readonly pid: number; readonly starttimeTicks?: string };
  /** Leaves the commit and branch out; reading them costs a process. */
  readonly skipGit?: boolean;
  readonly readGitHead?: (repoRoot: string) => string;
  readonly wallMs?: () => number;
  readonly monotonicNs?: () => bigint;
  readonly stateExists?: (stateRoot: string) => boolean;
  readonly append?: (path: string, text: string) => void;
}

/** What `read` answers, or nothing when it cannot. */
function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** A setting of the environment; a blank one counts as absent. */
function environment(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value === '' ? undefined : value;
}

function appendPrivately(path: string, text: string): void {
  appendFileSync(path, text, { mode: 0o600 });
}

function readBootId(): string {
  const id = attempt(() =>
    readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(),
  );
  return id !== undefined && /^[0-9a-f-]{8,}$/i.test(id)
    ? id.toLowerCase()
    : 'unknown-boot';
}

/** The start time of this process, field 22 of its stat line, which tells a reused PID apart. */
function readStartTicks(): string | undefined {
  const stat = attempt(() => readFileSync('/proc/self/stat', 'utf8'));
  // The command name, field 2, may hold spaces and parentheses.
  const ticks = stat?.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  return ticks !== undefined && /^\d+$/.test(ticks) ? ticks : undefined;
}

/** A checkout of this repository under /home by its folder's name; any other path as a hash. */
function repoRefOf(repoRoot: string) {
  const path = attempt(() => realpathSync(repoRoot));
  if (path === undefined) {
    const name = basename(repoRoot).slice(0, 64) || 'unknown';
    return { kind: 'basename', value: name };
  }
  const name = basename(path);
  return path.startsWith('/home/') && /^offscreen-rpg[-a-z0-9]*$/i.test(name)
    ? { kind: 'basename', value: name.slice(0, 64) }
    : {
        kind: 'hash',
        value: createHash('sha256').update(path).digest('hex').slice(0, 16),
      };
}

/** `<commit>|<refs>` of the checkout's last commit; empty when there is none. */
function readGitHead(repoRoot: string): string {
  const { status, stdout } = spawnSync(
    'git',
    ['-C', repoRoot, 'log', '-1', '--format=%H|%D'],
    { encoding: 'utf8', timeout: 3_000, maxBuffer: 512 },
  );
  return status === 0 ? stdout : '';
}

function parseGitHead(text: string): GitIdentity | undefined {
  const [head = '', refs = ''] = (text.trim().split('\n')[0] ?? '').split('|');
  if (!/^[0-9a-f]{7,40}$/i.test(head)) {
    return undefined;
  }
  const branch = /HEAD\s*->\s*([^,]+)/.exec(refs)?.[1] ?? 'HEAD';
  return { head, branch: branch.trim().slice(0, 128) };
}

/** The issue an operation belongs to: named in the environment, or by the branch `change/<id>-…`. */
function changeIdOf(git: GitIdentity | undefined): string | undefined {
  const named =
    environment('OFFSCREEN_MONITOR_CHANGE_ID') ??
    environment('OFFSCREEN_CHANGE_ID') ??
    '';
  const id = /^[a-z0-9]{2,16}$/i.test(named)
    ? named
    : /^change\/([a-z0-9]+)-/i.exec(git?.branch ?? '')?.[1];
  return id?.toLowerCase();
}

/** What the records of one operation share. */
interface OperationIdentity {
  readonly operationId: string;
  readonly parentOperationId: string | undefined;
  readonly name: string;
  readonly changeId: string | undefined;
}
interface Phase {
  readonly phaseId: string;
  readonly parentPhaseId: string | undefined;
  readonly phaseName: string;
}
interface EventDetails extends OperationIdentity, Partial<Phase> {
  readonly git?: GitIdentity | undefined;
  readonly result?: OperationResult;
}

export class OperationEventWriter {
  /** Why the first record or name was refused; empty while none was. */
  diagnostic = '';
  private sequence = 0;
  private readonly options: OperationWriterOptions;
  private readonly stateRoot: string;
  private readonly collectorSession = randomUUID();
  private readonly bootId: string;
  private readonly scopeId: string;
  private readonly process: OperationWriterOptions['process'];
  private readonly repoRef: ReturnType<typeof repoRefOf>;

  constructor(options: OperationWriterOptions = {}) {
    this.options = {
      ...options,
      disabled:
        options.disabled ?? process.env.OFFSCREEN_MONITOR_DISABLED === '1',
    };
    this.stateRoot =
      options.stateRoot ??
      environment('OFFSCREEN_MONITOR_STATE_ROOT') ??
      join(environment('HOME') ?? homedir(), '.local/state/offscreen-monitor');
    this.bootId = options.bootId ?? readBootId();
    const installation =
      options.installationId ??
      environment('OFFSCREEN_MONITOR_INSTALLATION_ID') ??
      'offscreen-operation-writer';
    this.scopeId = `${installation}:${this.bootId}:host`;
    const starttimeTicks = readStartTicks();
    this.process = options.process ?? {
      pid: process.pid,
      ...(starttimeTicks !== undefined && { starttimeTicks }),
    };
    this.repoRef = repoRefOf(options.repoRoot ?? process.cwd());
  }

  /** Records the start of an operation; nothing when its name may not be written. */
  begin(rawName: string): Operation | undefined {
    const name = this.label(rawName, 'name', 'invalid_operation_name');
    if (name === undefined) {
      return undefined;
    }
    const { repoRoot = process.cwd(), readGitHead: read = readGitHead } =
      this.options;
    const git = this.options.skipGit ? undefined : parseGitHead(read(repoRoot));
    const parent = environment('OFFSCREEN_MONITOR_OPERATION_ID') ?? '';
    const identity: OperationIdentity = {
      operationId: randomUUID(),
      parentOperationId: OPERATION_ID.test(parent) ? parent : undefined,
      name,
      changeId: changeIdOf(git),
    };
    this.emit('start', { ...identity, git });
    return new Operation(this, identity);
  }

  /** A name that may be written, or nothing and the reason. */
  label(text: string, field: string, invalid: string): string | undefined {
    const trimmed = text.trim();
    if (SECRET.test(trimmed)) {
      this.diagnose(`secret_like_${field}`);
      return undefined;
    }
    if (!LABEL.test(trimmed)) {
      this.diagnose(invalid);
      return undefined;
    }
    return trimmed;
  }

  emit(event: OperationEventKind, details: EventDetails): void {
    const {
      disabled = false,
      wallMs = Date.now,
      monotonicNs = () => process.hrtime.bigint(),
      stateExists = existsSync,
      append = appendPrivately,
    } = this.options;
    if (disabled || !stateExists(this.stateRoot)) {
      this.diagnose('monitor_state_unavailable');
      return;
    }
    this.sequence += 1;
    // JSON leaves out the fields that are undefined.
    const record = `${JSON.stringify({
      schemaVersion: 1,
      kind: 'operation',
      collectorSession: this.collectorSession,
      source: RECORD_SOURCE,
      scopeId: this.scopeId,
      observedAt: new Date(wallMs()).toISOString(),
      monotonicNs: monotonicNs().toString(),
      sequence: this.sequence,
      operation: {
        event,
        ...details,
        repoRef: this.repoRef,
        process: this.process,
        bootId: this.bootId,
      },
    })}\n`;
    if (Buffer.byteLength(record) > MAX_RECORD_BYTES) {
      this.diagnose('record_too_large');
      return;
    }
    try {
      append(join(this.stateRoot, `events-op-${randomUUID()}.jsonl`), record);
    } catch {
      this.diagnose('monitor_write_failed');
    }
  }

  private diagnose(reason: string): void {
    this.diagnostic ||= reason;
  }
}

/** One started operation. It ends once; what is recorded after that is ignored. */
export class Operation {
  readonly operationId: string;
  private readonly writer: OperationEventWriter;
  private readonly identity: OperationIdentity;
  private phase: Phase | undefined;
  private ended = false;

  constructor(writer: OperationEventWriter, identity: OperationIdentity) {
    this.writer = writer;
    this.identity = identity;
    this.operationId = identity.operationId;
  }

  /** The ID of the started phase; nothing when its name may not be written. */
  startPhase(rawName: string, parentPhaseId?: string): string | undefined {
    if (this.ended) {
      return undefined;
    }
    const phaseName = this.writer.label(
      rawName,
      'phaseName',
      'invalid_phase_name',
    );
    if (phaseName === undefined) {
      return undefined;
    }
    this.phase = { phaseId: randomUUID(), parentPhaseId, phaseName };
    this.writer.emit('phase-start', { ...this.identity, ...this.phase });
    return this.phase.phaseId;
  }

  endPhase(result: OperationResult): void {
    if (this.ended || !this.phase) {
      return;
    }
    const { phase } = this;
    this.phase = undefined;
    this.writer.emit('phase-end', { ...this.identity, ...phase, result });
  }

  finish(result: OperationResult): void {
    this.end('end', result);
  }

  fail(result: OperationResult): void {
    this.end('failure', result);
  }

  rollback(result: OperationResult): void {
    this.end('rollback', result);
  }

  private end(event: OperationEventKind, result: OperationResult): void {
    if (this.ended) {
      return;
    }
    this.ended = true;
    this.writer.emit(event, { ...this.identity, result });
  }
}
