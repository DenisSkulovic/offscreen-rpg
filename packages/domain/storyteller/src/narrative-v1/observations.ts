// Observation binding (I3), later-source and evidence resolution (I4), stage/alias capture (I5);
// CONSTRUCTION §1.2.2 and §4.
//
// One raw 128 KiB budget is shared by I3-I5. Fields are captured only when their phase is reached:
// the stage and artifact aliases are never touched until evidence has resolved. No module state, IO
// or live authority; the prepared registry and alias map are copied, never mutated.

import { captureField } from './capture.js';
import { encodeTuple } from './commitments.js';
import {
  NarrativeFault,
  parseArtifactAliases,
  parseLateSources,
  parseObservationBase,
  parseStage,
} from './contracts.js';
import type {
  Budget,
  E,
  Plain,
  Projection,
  TerminalObservations,
  WriterCandidateV1,
} from './contracts.js';
import type { PreparedContext } from './prepare.js';
import { addConsultation, validateProjection } from './projections.js';
import type { ConsultRegistry } from './projections.js';
import type { BoundDelivery } from './terminal.js';

const MAX_OBSERVATION_RAW_BYTES = 128 * 1024;
const MAX_OBSERVATION_AGGREGATE_BYTES = 64 * 1024;
const LATE_DESCRIPTOR_ID = 'library.read';

export type BoundObservations = {
  observations: TerminalObservations;
  evidence: readonly E[];
};

/** Detached plain tuples only, so compact JSON equality is exact structural equality. */
function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** D02 relation rule: supports = canon or labelled world/rule source; attributed-report = attributed. */
function relationAllowed(projection: Projection, relation: string): boolean {
  const role = projection[2];
  const authority = projection[3];
  switch (relation) {
    case 'inspiration':
      return true;
    case 'supports':
      return (
        authority === 'canon' ||
        (authority === 'source' && (role === 'world-reference' || role === 'rule-reference'))
      );
    case 'attributed-report':
      return authority === 'attributed';
    default:
      return false;
  }
}

/**
 * Maps candidate evidence, in original order, to exact E tuples from presented consultations only.
 * Unknown/unpresented alias, disallowed relation, or a repeated consultation/relation pair is evidence-mismatch. Output is freshly allocated.
 */
export function resolveEvidence(
  candidate: WriterCandidateV1,
  presentedByAlias: ReadonlyMap<string, Projection>,
): readonly E[] {
  const result: E[] = [];
  const seen = new Set<string>();
  for (const entry of candidate.evidence) {
    const projection = presentedByAlias.get(entry.alias);
    if (projection === undefined) throw new NarrativeFault('evidence-mismatch');
    if (!relationAllowed(projection, entry.relation)) throw new NarrativeFault('evidence-mismatch');
    const record = projection[1];
    const pair = JSON.stringify([record[0], entry.relation]);
    if (seen.has(pair)) throw new NarrativeFault('evidence-mismatch');
    seen.add(pair);
    result.push(
      structuredClone([
        record[2],
        entry.relation,
        record[3],
        record[4],
        record[5],
        record[0],
        record[6],
      ]) as unknown as E,
    );
  }
  return result;
}

/**
 * I3-I5 over the deferred observation shell. `context` is the re-prepared context (its registry and
 * alias map are copied here); `candidate` is already strictly parsed (I2). Refusal codes per phase.
 */
export function bindObservations(
  context: PreparedContext,
  bound: BoundDelivery,
  candidate: WriterCandidateV1,
): BoundObservations {
  const shell = bound.observationShell;
  const budget: Budget = {
    remaining: MAX_OBSERVATION_RAW_BYTES - bound.observationHeaderBytes,
  };
  if (budget.remaining < 0) throw new NarrativeFault('limit-exceeded');

  // I3: outer binding fields in listed order, exact equality with the prepared input.
  const rawBase: { [key: string]: Plain } = {
    scope: captureField(shell, 'scope', budget, 'delivery-mismatch', 'limit-exceeded'),
    view: captureField(shell, 'view', budget, 'delivery-mismatch', 'limit-exceeded'),
    grants: captureField(shell, 'grants', budget, 'delivery-mismatch', 'limit-exceeded'),
    stageId: captureField(shell, 'stageId', budget, 'delivery-mismatch', 'limit-exceeded'),
  };
  const base = parseObservationBase(rawBase);
  const input = context.input;
  if (
    !same(base.scope, input.scope) ||
    !same(base.view, input.view) ||
    !same(base.grants, input.grants) ||
    base.stageId !== input.stageId
  ) {
    throw new NarrativeFault('delivery-mismatch');
  }

  // I4: later sources against a fresh copy of the combined registry and alias map.
  const lateSources = parseLateSources(
    captureField(shell, 'laterSources', budget, 'evidence-mismatch', 'limit-exceeded'),
  );
  const registry: ConsultRegistry = {
    ids: new Set(context.registry.ids),
    meaningByKey: new Map(context.registry.meaningByKey),
  };
  const presented = new Map<string, Projection>(context.presentedByAlias);
  const initialAliases = presented.size;
  const projectionContext = { scope: input.scope, view: input.view, grants: input.grants };
  lateSources.forEach(([alias, projection, descriptor], index) => {
    if (alias !== `s${initialAliases + index + 1}`) throw new NarrativeFault('evidence-mismatch');
    if (
      descriptor[0] !== LATE_DESCRIPTOR_ID ||
      !context.prepared.selectedDescriptorRefs.some((selected) => same(selected, descriptor))
    ) {
      throw new NarrativeFault('evidence-mismatch');
    }
    if (projection[0] !== false) throw new NarrativeFault('evidence-mismatch');
    validateProjection(projection, projectionContext, 'late');
    addConsultation(registry, projection, 'late');
    presented.set(alias, projection);
  });
  const evidence = resolveEvidence(candidate, presented);

  // I5: only now capture stage, then artifact aliases; aggregate measured before returning.
  const stage = parseStage(captureField(shell, 'stage', budget, 'selection-mismatch', 'limit-exceeded'));
  const artifactAliases = parseArtifactAliases(
    captureField(shell, 'artifactAliases', budget, 'selection-mismatch', 'limit-exceeded'),
  );

  const observations = structuredClone({
    prepareDigest: bound.prepareDigest,
    deliveryId: bound.deliveryId,
    scope: base.scope,
    view: base.view,
    grants: base.grants,
    stageId: base.stageId,
    stage,
    laterSources: lateSources,
    artifactAliases,
  }) as TerminalObservations;

  // Aggregate framing for the cap only (not a digest); overflow is limit-exceeded.
  encodeTuple(
    [
      observations.prepareDigest,
      observations.deliveryId,
      observations.scope,
      observations.view,
      observations.grants,
      observations.stageId,
      [
        observations.stage.stageId,
        observations.stage.fence,
        observations.stage.state,
        observations.stage.pending,
        observations.stage.activeArtifacts,
      ],
      observations.laterSources,
      observations.artifactAliases,
    ],
    MAX_OBSERVATION_AGGREGATE_BYTES,
  );

  return { observations, evidence };
}
