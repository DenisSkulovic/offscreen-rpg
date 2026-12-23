import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ConfigurationError } from '../config/env.errors.js';
import type { ScriptedAnswers } from './script-module.types.js';

/** The configured module that answers in place of a provider (WRK-50). */
export class ScriptModuleClient {
  async load(module: string | undefined): Promise<ScriptedAnswers> {
    const answers =
      module === undefined
        ? undefined
        : this.toAnswers(await this.importModule(module));
    if (answers === undefined) {
      throw this.refusal();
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
      generation: async (id, signal) =>
        this.asResponse(await generation(id, signal)),
    };
  }

  private isCallable(value: unknown): value is (...args: unknown[]) => unknown {
    return typeof value === 'function';
  }

  private asResponse(result: unknown): Response {
    if (!(result instanceof Response)) {
      throw this.refusal();
    }
    return result;
  }

  private refusal(): ConfigurationError {
    return new ConfigurationError(
      'Invalid Worker configuration: MODELS_SCRIPT_MODULE',
    );
  }
}
