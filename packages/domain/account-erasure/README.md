# `@offscreen/account-erasure`

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The run that erases every account whose 30 days after its deletion are over. It decides which unit is asked in which order; each unit erases its own part. The folders under `src/` are listed in [Folders](REQUIREMENTS.md#folders).

The [Worker](../../../apps/worker/README.md)'s command `erase-accounts` makes one run; a release starts it every hour.

## Build and test

```bash
pnpm test:unit --filter=@offscreen/account-erasure
pnpm test:integration --filter=@offscreen/account-erasure
```
