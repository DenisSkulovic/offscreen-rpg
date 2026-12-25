// The order of test files under the Vitest command (CFG-48).
import { readFileSync } from 'node:fs';

import type { TestSpecification, Vitest } from 'vitest/node';

type Sequencer = Vitest['config']['sequence']['sequencer'];

/** The environment a file names in its first comment, or none. */
function environmentOf({ moduleId }: TestSpecification): string {
  const [, name = ''] =
    /@vitest-environment\s+(\S+)/u.exec(readFileSync(moduleId, 'utf8')) ?? [];
  return name;
}

/** The order of `Base`, with the files of one environment together. */
export function groupedByEnvironment(Base: Sequencer): Sequencer {
  return class {
    private readonly base: InstanceType<Sequencer>;

    constructor(vitest: Vitest) {
      this.base = new Base(vitest);
    }

    shard(files: TestSpecification[]) {
      return this.base.shard(files);
    }

    async sort(files: TestSpecification[]) {
      const groups = new Map<string, TestSpecification[]>();
      for (const file of await this.base.sort(files)) {
        const environment = environmentOf(file);
        groups.set(environment, [...(groups.get(environment) ?? []), file]);
      }
      return [...groups.values()].flat();
    }
  };
}
