// Pure terminal interpretation (I0-I6) and body codec; CONSTRUCTION §5, NARRATIVE-V1 §4.
//
// Orchestrates the private phase outputs in fixed order and nothing else: no raw prewalk of the
// arguments, no module state, IO, logging, persistence, provider, retry or repair. The result carries
// the validated scene, selected A, ordered E and the local body commitment; it has no result, seal,
// grant or eligibility identity.

import { encodeTuple } from './commitments.js';
import { NarrativeFault } from './contracts.js';
import type { InterpretResult, ValidatedNarrativeBody } from './contracts.js';
import { bindObservations } from './observations.js';
import { prepareValidated } from './prepare.js';
import { resolveSelection } from './selection.js';
import { parseWriterCandidate, validateDeliveryBinding } from './terminal.js';

const MAX_BODY_BYTES = 64 * 1024;

/**
 * I0-I6. Known faults (including `non-success` from a matching non-completed delivery) become
 * `{status:'refused',code}`; any unexpected failure fails closed as invalid-content.
 */
export function interpretNarrative(
  input: unknown,
  preparedCommitment: unknown,
  delivery: unknown,
  observations: unknown,
): InterpretResult {
  try {
    const context = prepareValidated(input); // I0
    const bound = validateDeliveryBinding(context.prepared, preparedCommitment, delivery, observations); // I1
    const candidate = parseWriterCandidate(bound.candidate); // I2
    const checked = bindObservations(context, bound, candidate); // I3-I5
    const selected = resolveSelection(context, checked.observations, candidate, checked.evidence); // I6

    const base = context.input;
    const stage = checked.observations.stage;
    const scene = candidate.scene;
    const sceneTuple = [
      scene.title,
      scene.paragraphs,
      scene.prompt,
      scene.choices.map((choice) => [
        choice.localKey,
        choice.label,
        choice.intent,
        choice.description ?? null,
      ]),
    ];
    const commitment = encodeTuple(
      [
        'storyteller.body.v1',
        base.scope,
        base.view,
        base.grants,
        base.reservedSceneId,
        base.stageId,
        stage.fence,
        base.inputDigest,
        bound.prepareDigest,
        bound.deliveryId,
        sceneTuple,
        selected,
        checked.evidence,
      ],
      MAX_BODY_BYTES,
    );

    const body: ValidatedNarrativeBody = structuredClone({
      scope: base.scope,
      view: base.view,
      grants: base.grants,
      reservedSceneId: base.reservedSceneId,
      stageId: base.stageId,
      fence: stage.fence,
      inputDigest: base.inputDigest,
      prepareDigest: bound.prepareDigest,
      deliveryId: bound.deliveryId,
      scene,
      selectedArtifacts: selected,
      evidence: checked.evidence,
      commitment,
    });
    return { status: 'candidate', value: body };
  } catch (error) {
    if (error instanceof NarrativeFault) return { status: 'refused', code: error.code };
    return { status: 'refused', code: 'invalid-content' };
  }
}
