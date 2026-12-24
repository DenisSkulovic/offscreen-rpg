// A disposable copy of a Compose group of this checkout: its own project, ports and volumes, from a
// copy of the group's files. It removes only its own project.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';

export const run = promisify(execFile);

export const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

const PORTS_FILE = 'ports.env';

const Member = z.object({
  ID: z.string(),
  Service: z.string(),
  Publishers: z
    .array(
      z.object({
        URL: z.string(),
        PublishedPort: z.number(),
        TargetPort: z.number(),
      }),
    )
    .nullish(),
});

export interface GroupFiles {
  /** What its project is called, before a random part. */
  readonly name: string;
  readonly composeFile: string;
  readonly folders: readonly string[];
  /** The variables of the Compose file that hold its ports. */
  readonly ports: Readonly<Record<string, string>>;
  /** Files that only the copy has, such as its credentials. */
  readonly files: Readonly<Record<string, string>>;
}

export class DisposableGroup {
  readonly folder: string;
  private readonly project: string;
  private readonly composeFile: string;

  constructor({ name, composeFile, folders, ports, files }: GroupFiles) {
    this.project = `${name}-${randomBytes(4).toString('hex')}`;
    this.composeFile = composeFile;
    this.folder = mkdtempSync(join(tmpdir(), `${name}-`));
    for (const path of [composeFile, ...folders]) {
      cpSync(join(ROOT, path), join(this.folder, path), { recursive: true });
    }
    const lines = Object.entries(ports).map((entry) => entry.join('='));
    this.write(PORTS_FILE, `${lines.join('\n')}\n`);
    for (const [path, text] of Object.entries(files)) {
      this.write(path, text);
    }
  }

  write(path: string, text: string): void {
    writeFileSync(join(this.folder, path), text, { mode: 0o600 });
  }

  /**
   * Runs Compose with relative paths, which it resolves from the copy: this also works with a Docker
   * CLI that runs outside the Linux file system, such as Docker Desktop's under WSL.
   */
  async compose(...args: string[]): Promise<string> {
    const { stdout } = await run(
      'docker',
      [
        'compose',
        ...['--project-name', this.project],
        ...['--env-file', PORTS_FILE],
        ...['--file', this.composeFile],
        ...args,
      ],
      { cwd: this.folder, timeout: 240_000 },
    );
    return stdout;
  }

  async up(): Promise<void> {
    await this.compose('up', '--detach', '--pull', 'missing');
  }

  async members() {
    const lines = await this.compose('ps', '--format', 'json');
    return lines
      .trim()
      .split('\n')
      .map((line) => Member.parse(JSON.parse(line)));
  }

  /** `[member, address, published port, port inside]` of every published port. */
  async publishedPorts() {
    const members = await this.members();
    return members.flatMap(({ Service, Publishers }) =>
      (Publishers ?? [])
        .filter(({ PublishedPort }) => PublishedPort !== 0)
        .map((port) => [
          Service,
          port.URL,
          String(port.PublishedPort),
          port.TargetPort,
        ]),
    );
  }

  /** What `docker inspect` prints for each member with this format. */
  async inspect(format: string): Promise<string[]> {
    const members = await this.members();
    const { stdout } = await run('docker', [
      'inspect',
      '--format',
      format,
      ...members.map(({ ID }) => ID),
    ]);
    return stdout.trim().split('\n');
  }

  async assertMemoryCeilings(members: number): Promise<void> {
    const limits = await this.inspect('{{.HostConfig.Memory}}');
    assert.equal(limits.length, members);
    for (const limit of limits) {
      assert.ok(Number(limit) > 0, 'a member has no memory limit');
    }
  }

  async remove(): Promise<void> {
    await this.compose('down', '--volumes', '--timeout', '5');
    rmSync(this.folder, { recursive: true, force: true });
  }
}
