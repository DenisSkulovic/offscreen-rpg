import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { GenerationScript, WireScript } from '@offscreen/models/execution';
import { ConfigurationError } from '../config/env.errors.js';

/** What a scripted provider answers: a request, and its record of a generation. */
export interface ScriptedAnswers {
  readonly script: WireScript;
  readonly generation: GenerationScript;
}

const refusal = () =>
  new ConfigurationError('Invalid Worker configuration: MODELS_SCRIPT_MODULE');

/** The configured module that answers in place of a provider (WRK-50). */
export class ScriptModuleClient {
  async load(module: string | undefined): Promise<ScriptedAnswers> {
    const answers =
      module === undefined
        ? undefined
        : this.toAnswers(await this.importModule(module));
    if (answers === undefined) {
      throw refusal();
    }
    return answers;
  }

  /** Nothing when the module cannot be loaded, whatever the reason. */
  private async importModule(module: string): Promise<unknown> {
    try {
      return await import(pathToFileURL(resolve(module)).href);
    } catch {
      return undefined;
    }
  }

  private toAnswers(value: unknown): ScriptedAnswers | undefined {
    if (
      typeof value !== 'object' ||
      value === null ||
      !('script' in value) ||
      !('generation' in value)
    ) {
      return undefined;
    }
    const { script, generation } = value;
    if (!this.isCallable(script) || !this.isCallable(generation)) {
      return undefined;
    }
    return {
      script: async (wire) => this.asResponse(await script(wire)),
      generation: async (id) => this.asResponse(await generation(id)),
    };
  }

  private isCallable(value: unknown): value is (...args: unknown[]) => unknown {
    return typeof value === 'function';
  }

  private asResponse(result: unknown): Response {
    if (!(result instanceof Response)) {
      throw refusal();
    }
    return result;
  }
}
