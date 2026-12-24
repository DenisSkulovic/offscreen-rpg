/** A refused telemetry configuration: variable names only, since values may be sensitive. */
export class InvalidTelemetryConfigError extends Error {
  override readonly name = 'InvalidTelemetryConfigError';
  readonly variables: readonly string[];

  constructor(variables: readonly string[]) {
    super(`Invalid telemetry configuration: ${variables.join(', ')}`);
    this.variables = variables;
  }
}
