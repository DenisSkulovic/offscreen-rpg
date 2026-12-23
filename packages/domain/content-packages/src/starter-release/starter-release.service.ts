import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { SourceFileClient } from '../source-files/source-file.client.js';
import { templateCatalogueSchema } from '../starter-templates/template-catalogue.schema.js';
import {
  validateTemplates,
  type PreparedTemplate,
} from '../starter-templates/template.rules.js';
import { selectListed } from './inventory.rules.js';
import { starterReleaseInventorySchema } from './inventory.schema.js';
import { parseJson } from './release-document.mapper.js';
import { ListedStarterRelease } from './starter-release.state.js';
import type { StarterRelease } from './starter-release.types.js';

const maximumStarterDescriptorBytes = 64 * 1024;
const maximumStarterBodyBytes = 256 * 1024;

/** Reads a starter tree once and returns the release, or refuses the whole tree. */
export class StarterReleaseService {
  constructor(private readonly files: Pick<SourceFileClient, 'readFile'>) {}

  async read(rootDir: string): Promise<StarterRelease> {
    const root = await realpath(resolve(rootDir));
    const inventory = starterReleaseInventorySchema.parse(
      await this.readDescriptor(root, 'releases.json'),
    );
    const templates = await this.readTemplates(root);
    return new ListedStarterRelease(selectListed(inventory, templates));
  }

  private async readTemplates(root: string): Promise<PreparedTemplate[]> {
    const catalogue = templateCatalogueSchema.parse(
      await this.readDescriptor(root, 'templates/templates.json'),
    );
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
    }
    return validateTemplates(catalogue, bodies);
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
