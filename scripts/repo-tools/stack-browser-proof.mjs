const BROWSER_STEPS = [
  ['signedIn', 'sign-in'],
  ['started', 'start'],
  ['acted', 'action'],
  ['continued', 'continue'],
  ['readBack', 'read'],
  ['forked', 'fork'],
];

/** @param {Record<string, unknown>} proof */
function missingStepDiagnostics(proof) {
  return BROWSER_STEPS.filter(([key]) => proof[key] !== true).map(
    ([, label]) => `Browser acceptance missing step: ${label}.`,
  );
}

/** @param {{ adminControlStatus?: number | null, wrongActorStatus?: number | null }} proof */
function statusDiagnostics(proof) {
  const diagnostics = [];
  if (proof.adminControlStatus !== 200) {
    diagnostics.push(
      `Staff /control was not readable (status ${proof.adminControlStatus ?? 'null'}).`,
    );
  }
  if (proof.wrongActorStatus !== 401 && proof.wrongActorStatus !== 403) {
    diagnostics.push(
      `Wrong actor was not forbidden (status ${proof.wrongActorStatus ?? 'null'}).`,
    );
  }
  return diagnostics;
}

/** @param {{ podUidBefore?: string | null, podUidAfter?: string | null, continuity?: boolean }} proof */
function podReplacementShown(proof) {
  return Boolean(
    proof.podUidBefore &&
    proof.podUidAfter &&
    proof.podUidBefore !== proof.podUidAfter &&
    proof.continuity === true,
  );
}

/**
 * A browser proof that only saw /health is a failure. Headlamp desktop remains an operator residual.
 * @param {{
 *   healthOnly?: boolean,
 *   signedIn?: boolean,
 *   started?: boolean,
 *   acted?: boolean,
 *   continued?: boolean,
 *   readBack?: boolean,
 *   forked?: boolean,
 *   adminControlStatus?: number | null,
 *   wrongActorStatus?: number | null,
 *   headlampDesktop?: boolean,
 *   podUidBefore?: string | null,
 *   podUidAfter?: string | null,
 *   continuity?: boolean,
 * }} proof
 */
export function assessBrowserProof(proof) {
  if (proof.healthOnly === true) {
    return {
      ok: false,
      exitCode: 1,
      diagnostics: [
        'Browser acceptance refuses a smoke that only saw /health.',
      ],
      residual: [],
      dataReset: false,
    };
  }
  const diagnostics = [
    ...missingStepDiagnostics(proof),
    ...statusDiagnostics(proof),
  ];
  const residual = [];
  if (proof.headlampDesktop !== true) {
    residual.push(
      'Headlamp desktop Pod delete is the operator task and was not run.',
    );
  } else if (!podReplacementShown(proof)) {
    diagnostics.push(
      'Headlamp Pod replacement did not show a new UID and story continuity.',
    );
  }
  return {
    ok: diagnostics.length === 0,
    exitCode: diagnostics.length === 0 ? 0 : 1,
    diagnostics,
    residual,
    dataReset: false,
  };
}
