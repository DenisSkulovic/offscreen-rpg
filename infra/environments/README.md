# Environments

Read-only status of the infrastructure toolkit's platform services under the `release` profile (`pnpm infra:status --env release`, context `kind-offscreen-release`), their selection and presentation.

## Requirements

### Purpose

Let an operator see, for the `release` profile, whether each selected platform service is absent, installed, ready or not, in human or machine-readable form.

### Required behavior

- **Read-only.** Status never mutates the environment and grants no permission to do so.
- **Structural vocabulary.** Each service is reported with its own readiness semantics, distinguishing not installed, installed, not ready and unreadable. An absent optional service is reported as not installed, never as a failure of the core platform or as a reason to install it. The command's exit status alone is not proof that a service is ready.
- **Output modes.** Human output and a JSON mode are available. The default stays JSON while machine consumers depend on it, and the mode never changes what the command observes or its exit status. The general command rules are in [operator control](../../docs/system/observability-and-operability.md#operator-control).
