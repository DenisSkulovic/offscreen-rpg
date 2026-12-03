/**
 * Minimal process environment checks for the inactive worker scaffold. Refusals
 * are static codes only; no environment value or key is ever echoed.
 */
import { Refusal } from './diagnostics.js';

/** Same pattern the Core qualification environment uses to refuse credentials. */
const CREDENTIAL =
  /(^|_)(API_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)($|_)|OTEL_EXPORTER_|^(OPENAI|ANTHROPIC|AWS|AZURE|GOOGLE)_/i;

export function validateProcessEnv(env: Readonly<Record<string, string | undefined>>): void {
  for (const key of Object.keys(env)) {
    if (CREDENTIAL.test(key) && env[key] !== undefined) throw new Refusal('config-credential-refused');
  }
}