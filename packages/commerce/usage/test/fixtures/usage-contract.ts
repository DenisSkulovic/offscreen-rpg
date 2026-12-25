import { attemptContract } from './attempt-contract.js';
import { closingContract } from './closing-contract.js';
import { ContractCase } from './contract-case.js';
import type { ContractSubject } from './contract-case.js';
import { openingContract } from './opening-contract.js';
import { reconciliationContract } from './reconciliation-contract.js';
import { settlementContract } from './settlement-contract.js';

/**
 * What Usage promises its consumers (USG-234). The same cases run against the fake as unit tests
 * and against the real Usage as integration tests, so the fake cannot drift from it.
 */
export function usageContract(provide: () => ContractSubject): void {
  const start = async (): Promise<ContractCase> => {
    const subject = provide();
    return new ContractCase(subject, await subject.payer());
  };
  openingContract(start);
  attemptContract(start);
  settlementContract(start);
  reconciliationContract(start);
  closingContract(start);
}
