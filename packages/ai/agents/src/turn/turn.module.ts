// Wires the turn over the ports one host supplies.
import type { TurnPorts } from './ports.types.js';
import { StepService } from './step.service.js';
import { ToolBatchService } from './tool-batch.service.js';
import { TurnService } from './turn.service.js';

export function createTurnService(ports: TurnPorts): TurnService {
  const steps = new StepService(ports);
  return new TurnService(steps, new ToolBatchService(ports, steps));
}
