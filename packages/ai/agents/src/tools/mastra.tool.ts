// One Mastra tool bound as an ordinary LocalToolBinding at one pinned version (AGT-58 to AGT-66).
// Mastra's own input schema runs (native defaults apply), the raw and effective inputs are kept as
// custody, and the shared settlement owns cancellation, the effect-fact sink and classification.
import type { AnyWorkspace } from '@mastra/core/workspace';
import { copyAsJson, jsonBytes } from '../canonical-json.mapper.js';
import type { InvocationSettlementService } from './invocation-settlement.service.js';
import type {
  InvocationContext,
  InvocationResult,
  LocalToolBinding,
  ObserveEffect,
  Projected,
} from './invocation.types.js';
import { checkInput, type Checked } from './mastra-input.rules.js';
import type { MastraTool } from './mastra-tool.rules.js';
import { ProviderCallsState } from './provider-calls.state.js';
import type { ToolProvider } from './workspace-tool.types.js';

export interface BindingSpec {
  name: string;
  kind: 'read' | 'write';
  tool: MastraTool;
  maxInputBytes: number;
  maxOutputBytes: number;
}

export class MastraBoundTool implements LocalToolBinding {
  readonly name: string;
  readonly kind: 'read' | 'write';
  readonly definition: LocalToolBinding['definition'];

  constructor(
    private readonly spec: BindingSpec,
    private readonly settlement: InvocationSettlementService,
    /** Absent for a tool that uses no workspace. */
    private readonly provider?: ToolProvider,
  ) {
    this.name = spec.name;
    this.kind = spec.kind;
    this.definition = Object.freeze({
      description: spec.tool.description ?? '',
      inputSchema: spec.tool.inputSchema,
    });
    Object.freeze(this);
  }

  async invoke(
    raw: unknown,
    context: InvocationContext,
  ): Promise<InvocationResult> {
    const checked = checkInput(this.spec, raw, context);
    if ('outcome' in checked) {
      return checked;
    }
    const result = await this.settlement.settle({
      isWrite: this.kind === 'write',
      signal: context.signal,
      effectKey: context.effectKey,
      run: (observe) => this.callMastra(checked, context, observe),
      project: (value) => this.project(value),
    });
    return { ...result, custody: checked.custody(checked.effective) };
  }

  /** Runs Mastra over the tracked workspace; a refusal it met replaces its result (AGT-63 to AGT-65). */
  private async callMastra(
    { effective, intentSha256 }: Checked,
    context: InvocationContext,
    observe: ObserveEffect,
  ): Promise<unknown> {
    const calls = new ProviderCallsState(this.provider?.refusalOf);
    try {
      const workspace: AnyWorkspace | undefined =
        await this.provider?.workspaceFor(
          { effectKey: context.effectKey, intentSha256, observe },
          calls,
        );
      let value: unknown;
      try {
        value = await this.spec.tool.execute(effective, {
          workspace,
          abortSignal: context.signal,
        });
      } catch (error) {
        throw calls.refusal(this.kind, calls.classify(error)) ?? error;
      }
      // Mastra's tree and search tools swallow provider errors and answer with what is left.
      const swallowed = calls.refusal(this.kind, undefined);
      if (swallowed !== undefined) {
        throw swallowed;
      }
      calls.failureInText(this.kind, this.name, value);
      return value;
    } finally {
      // No fact and no mutating filesystem call entered: nothing can have committed.
      if (!calls.enteredMutation) {
        observe({ kind: 'known-no-effect' });
      }
    }
  }

  private project(value: unknown): Projected {
    const allowed = this.spec.maxOutputBytes;
    try {
      const output = copyAsJson(value);
      const bytes = jsonBytes(value);
      if (output === undefined || bytes === undefined) {
        return { ok: false };
      }
      return bytes <= allowed
        ? { ok: true, output }
        : { ok: false, tooLarge: { bytes, allowed } };
    } catch {
      return { ok: false };
    }
  }
}
