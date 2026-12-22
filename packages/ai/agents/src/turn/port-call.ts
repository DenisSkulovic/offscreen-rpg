import type { ProposedCall, ToolOutcome, TurnPorts } from './ports.js';

/** One call through the port; a throw is an unknown effect (AGT-18). */
export async function invokeThroughPort(
  ports: TurnPorts,
  call: ProposedCall,
  ordinal: number,
  effectKey: string,
): Promise<ToolOutcome> {
  try {
    return await ports.invokeTool({
      ordinal,
      effectKey,
      toolName: call.toolName,
      toolCallId: call.toolCallId,
      input: call.input,
    });
  } catch {
    return { kind: 'unknown', recoveryRef: `recover:${effectKey}` };
  }
}
