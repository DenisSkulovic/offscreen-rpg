import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { SourceFileClient } from '../source-files/source-file.client.js';
import {
  templateCatalogueSchema,
  type TemplateCatalogue,
} from '../starter-templates/template-catalogue.schema.js';
import {
  validateTemplates,
  type PreparedTemplate,
} from '../starter-templates/template.rules.js';
import { parseJson } from './release-document.mapper.js';
import { ListedStarterRelease } from './starter-release.state.js';
import type { SetupCheck, StarterRelease } from './starter-release.types.js';

const maximumStarterDescriptorBytes = 64 * 1024;
const maximumStarterBodyBytes = 256 * 1024;
/** CPK-38. */
const maximumSetupDocuments = 64;
const maximumSetupBytes = 1024 * 1024;
const cataloguePath = 'templates/templates.json';

type Entry = TemplateCatalogue['templates'][number];

/** Reads a starter tree once and returns the release, or refuses the whole tree. */
export class StarterReleaseService {
  constructor(
    private readonly files: Pick<SourceFileClient, 'readFile'>,
    private readonly check: SetupCheck,
  ) {}

  async read(rootDir: string): Promise<StarterRelease> {
    const root = await realpath(resolve(rootDir));
    const templates = await this.readTemplates(root);
    this.requireUsableSetups(templates);
    return new ListedStarterRelease(templates);
  }

  private async readTemplates(root: string): Promise<PreparedTemplate[]> {
    const catalogue = await this.readCatalogue(root);
    const bodies = new Map<string, Uint8Array>();
    for (const entry of catalogue.templates) {
      bodies.set(
        entry.file,
        await this.files.readFile(
          root,
          `templates/${entry.file}`,
          maximumStarterBodyBytes,
        ),
      );
      await this.readDocuments(root, entry, bodies);
    }
    return validateTemplates(catalogue, bodies);
  }

  /** CPK-33: a refusal of what the catalogue holds names it. */
  private async readCatalogue(root: string): Promise<TemplateCatalogue> {
    const parsed = templateCatalogueSchema.safeParse(
      await this.readDescriptor(root, cataloguePath),
    );
    if (!parsed.success) {
      throw new Error(`${cataloguePath} is refused: ${parsed.error.message}`);
    }
    return parsed.data;
  }

  private async readDocuments(
    root: string,
    { key, setup }: Entry,
    bodies: Map<string, Uint8Array>,
  ): Promise<void> {
    if (!setup) {
      return;
    }
    const refused = (what: string) =>
      new Error(`${cataloguePath}: the setup of starter ${key} ${what}`);
    if (setup.documents.length > maximumSetupDocuments) {
      throw refused(
        `names more than ${String(maximumSetupDocuments)} documents`,
      );
    }
    let total = 0;
    for (const { path } of setup.documents) {
      const bytes = await this.files.readFile(
        root,
        `templates/${key}/${path}`,
        maximumStarterBodyBytes,
      );
      total += bytes.byteLength;
      if (total > maximumSetupBytes) {
        throw refused(
          `holds more than ${String(maximumSetupBytes)} bytes of documents`,
        );
      }
      bodies.set(`${key}/${path}`, bytes);
    }
  }

  private requireUsableSetups(templates: readonly PreparedTemplate[]): void {
    for (const { key, text, setup } of templates) {
      const problems = setup ? this.check({ prompt: text, ...setup }) : [];
      if (problems.length > 0) {
        throw new Error(
          `setup-refused: ${cataloguePath}: the setup of starter ${key} (templates/${key}.md): ${problems.join('; ')}`,
        );
      }
    }
  }

  private async readDescriptor(root: string, path: string): Promise<unknown> {
    const bytes = await this.files.readFile(
      root,
      path,
      maximumStarterDescriptorBytes,
    );
    return parseJson(bytes, path);
  }
}
