// Wires the turn over the ports one host supplies.
import type { TurnPorts } from '../ports/ports.types.js';
import { TurnService } from './turn.service.js';

export function createTurnService(ports: TurnPorts): TurnService {
  return new TurnService(ports);
}
