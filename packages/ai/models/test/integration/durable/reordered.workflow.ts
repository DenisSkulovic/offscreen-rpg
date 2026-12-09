// AGF-06 T02: D4 negative. The same Workflow type name and the same turn, but the Activity ORDER differs: a
// readback Activity is scheduled before every generation Activity. Replaying the D3 history under this code must
// fail with a determinism violation (the history's next scheduled Activity is `generateAgentStep`).
import { executeAgentTurn } from './agent-turn.workflow.ts';
import type { AgentTurnInput, AgentTurnResult } from './agent-turn.workflow.ts';

export type { AgentTurnInput, AgentTurnResult } from './agent-turn.workflow.ts';
export { identityQuery } from './agent-turn.workflow.ts';

export async function agentTurnWorkflow(
  input: AgentTurnInput,
): Promise<AgentTurnResult> {
  return executeAgentTurn(input, {
    beforeGeneration: async (control, admitted) => {
      await control.readbackAgentTool({
        taskId: admitted.taskId,
        toolName: 'reordered',
        input: null,
      });
    },
  });
}
